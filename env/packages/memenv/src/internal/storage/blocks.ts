import { FileSystemError } from "@trajs/env";
import { Effect, Option, Stream } from "effect";
import type { SqlClient } from "effect/sql/SqlClient";

export interface Block {
  readonly start: number;
  readonly firstLine: number;
  readonly data: Uint8Array;
}

export interface Cursor {
  readonly size: number;
  readonly lines: number;
  readonly partial: number;
}

const blockSize = 64 * 1024;
const pageSize = 8;

export const make = (sql: SqlClient) => {
  const insertObject = Effect.fnUntraced(function* (body: string, bytes: Uint8Array) {
    for (let start = 0; start < bytes.length; start += blockSize) {
      const data = bytes.subarray(start, start + blockSize);

      yield* sql`INSERT INTO block (body, start, data) VALUES (${body}, ${start}, ${data})`;
    }
  });

  const insertFile = Effect.fnUntraced(function* (
    body: string,
    bytes: Uint8Array,
    cursor?: Cursor,
  ) {
    let { size, lines, partial } = cursor ?? { size: 0, lines: 0, partial: 0 };

    for (let offset = 0; offset < bytes.length;) {
      const chunk = bytes.subarray(offset, offset + blockSize);
      const end = chunk.length === blockSize ? chunk.lastIndexOf(10) + 1 : 0;
      const data = end >= blockSize / 2 ? chunk.subarray(0, end) : chunk;
      const firstLine = lines + 1;
      const fragment = partial || Number(data.at(-1) !== 10);

      for (let i = data.indexOf(10); i >= 0; i = data.indexOf(10, i + 1)) lines++;

      yield* sql`INSERT INTO block (body, start, firstLine, fragment, data)
        VALUES (${body}, ${size}, ${firstLine}, ${fragment}, ${data})`;

      size += data.length;
      offset += data.length;
      partial = Number(data.at(-1) !== 10);
    }

    return { size, lines, partial };
  });

  const blocks = (body: string, end: number, options?: { start?: number; needle?: Uint8Array }) => {
    const start = options?.start ?? 0;

    const filter = options?.needle
      ? sql`AND (fragment = 1 OR instr(data, ${options.needle}) > 0)`
      : sql``;

    return Stream.paginate(start, (offset) =>
      sql<Block>`SELECT start, firstLine, data FROM block
        WHERE body = ${body} AND start >= ${offset} AND start < ${end} ${filter}
        ORDER BY start LIMIT ${pageSize}`.pipe(
        Effect.map(
          (rows) =>
            [
              rows,
              rows.length === pageSize ? Option.some(rows[pageSize - 1].start + 1) : Option.none(),
            ] as const,
        ),
      ),
    );
  };

  const range = (body: string, position: number, end: number) =>
    blocks(body, end, { start: Math.max(0, position - blockSize + 1) }).pipe(
      Stream.map(({ start, data }) => data.subarray(Math.max(0, position - start), end - start)),
      Stream.filter((data) => data.length > 0),
    );

  const objectRange = (body: string, position: number, end: number) =>
    blocks(body, end, { start: position - (position % blockSize) });

  const copy = (source: string, target: string) =>
    sql`INSERT INTO block (body, start, firstLine, fragment, data)
        SELECT ${target}, start, firstLine, fragment, data FROM block WHERE body = ${source}`.pipe(
      Effect.asVoid,
    );

  const tail = (
    { path, body, size, lines, partial }: Cursor & { path: string; body: string },
    count: number,
  ) =>
    Effect.gen(function* () {
      const first = lines + partial - count + 1;

      if (first <= 1) return blocks(body, size).pipe(Stream.map(({ data }) => data));

      // Start before the target line, which may span several blocks.
      const [row] = yield* sql<{ start: number }>`SELECT start FROM block
          WHERE body = ${body} AND firstLine < ${first} ORDER BY start DESC LIMIT 1`;

      if (!row) return yield* FileSystemError.notFound(path);

      return blocks(body, size, { start: row.start }).pipe(
        Stream.map(({ data, firstLine }) => {
          let offset = 0;

          for (let line = firstLine; line < first; line++) {
            const end = data.indexOf(10, offset);

            if (end < 0) return data.subarray(data.length);

            offset = end + 1;
          }

          return data.subarray(offset);
        }),
        Stream.filter((data) => data.length > 0),
      );
    }).pipe(Stream.unwrap);

  return { insertFile, scan: blocks, range, insertObject, objectRange, copy, tail };
};
