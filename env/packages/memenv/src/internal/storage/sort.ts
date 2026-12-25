import { randomUUID } from "node:crypto";

import { FileSystemError } from "@trajs/env";
import { Effect, Option, Stream } from "effect";
import type { SqlClient } from "effect/sql/SqlClient";

export interface SortOptions {
  readonly key: (line: string) => string | number;
  readonly reverse: boolean;
  readonly stable: boolean;
  readonly unique: boolean;
}

export const make = (sql: SqlClient) =>
  Effect.fnUntraced(function* <E>(source: Stream.Stream<string, E>, options: SortOptions) {
    const input = sql(randomUUID());
    const output = sql(randomUUID());
    const unique = options.unique ? sql`UNIQUE` : sql``;
    const order = options.reverse ? sql`DESC` : sql`ASC`;
    const tie = options.stable || options.unique ? sql`rowid` : sql`line ${order}`;
    const failed = (cause: Error) => FileSystemError.failed("sort", cause);

    yield* Effect.acquireRelease(
      sql`CREATE TEMP TABLE ${input} (value ${unique}, line TEXT)`.pipe(Effect.mapError(failed)),
      () => sql`DROP TABLE ${input}`.pipe(Effect.orDie),
    );

    yield* source.pipe(
      Stream.map((line) => ({ value: options.key(line), line })),
      Stream.grouped(256),
      Stream.runForEach((rows) =>
        sql`INSERT OR IGNORE INTO ${input} ${sql.insert(rows)}`.pipe(Effect.mapError(failed)),
      ),
    );

    yield* Effect.acquireRelease(
      sql`CREATE TEMP TABLE ${output} AS SELECT line FROM ${input} ORDER BY value ${order}, ${tie}`.pipe(
        Effect.mapError(failed),
      ),
      () => sql`DROP TABLE ${output}`.pipe(Effect.orDie),
    );

    return Stream.paginate(0, (cursor) =>
      sql<{
        line: string;
      }>`SELECT line FROM ${output} WHERE rowid > ${cursor} ORDER BY rowid LIMIT 256`.pipe(
        Effect.mapError(failed),
        Effect.map(
          (rows) =>
            [
              rows,
              rows.length === 256 ? Option.some(cursor + rows.length) : Option.none(),
            ] as const,
        ),
      ),
    ).pipe(Stream.map(({ line }) => line + "\n"));
  });
