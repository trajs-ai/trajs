import { Effect, Option, Stream } from "effect";
import type { SqlClient } from "effect/sql/SqlClient";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
const pageSize = 128;

interface Row {
  readonly key: Uint8Array;
  readonly body: string;
  readonly size: number;
  readonly modified: number;
}

export const make = (sql: SqlClient) => {
  const lookup = (key: string) =>
    sql<Row>`SELECT * FROM object WHERE key = ${encoder.encode(key)}`.pipe(
      Effect.map((rows) => rows.at(0)),
    );

  const list = (prefix: string) => {
    const first = encoder.encode(prefix);
    const last = new Uint8Array(first.length + 1);

    last.set(first);
    last[first.length] = 255;

    return Stream.paginate(first, (start) =>
      sql<
        Omit<Row, "body">
      >`SELECT key, size, modified FROM object WHERE key >= ${start} AND key < ${last}
        ORDER BY key LIMIT ${pageSize}`.pipe(
        Effect.map((rows) => {
          const next = rows.length === pageSize ? rows[pageSize - 1].key : undefined;
          const cursor = next ? Option.some(new Uint8Array([...next, 0])) : Option.none();

          return [rows, cursor] as const;
        }),
      ),
    ).pipe(Stream.map(({ key, size, modified }) => ({ key: decoder.decode(key), size, modified })));
  };

  const remove = (key: string) =>
    sql`DELETE FROM object WHERE key = ${encoder.encode(key)}`.pipe(Effect.asVoid);

  const insert = (key: string, body: string, size: number, modified: number) =>
    sql`INSERT INTO object (key, body, size, modified)
        VALUES (${encoder.encode(key)}, ${body}, ${size}, ${modified})`.pipe(Effect.asVoid);

  return { lookup, list, remove, insert };
};
