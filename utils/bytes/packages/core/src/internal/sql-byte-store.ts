import { Effect } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlError from "effect/sql/SqlError";

import type { ByteStore, ByteStoreError, layerSql } from "#/BytesStore.ts";
import * as Chunked from "#/internal/chunked-byte-store.ts";

interface ChunkRow {
  readonly total: number;
  readonly value: Uint8Array;
}

export const make = (
  options: Parameters<typeof layerSql>[0],
  fromError: typeof ByteStoreError.from,
  notFound: (key: string) => ByteStoreError,
): Effect.Effect<ByteStore, SqlError.SqlError, SqlClient.SqlClient> =>
  Effect.gen(function* () {
    const sql = (yield* SqlClient.SqlClient).withoutTransforms();
    const tableName = options?.table ?? "trajs_byte_store";
    const table = sql(tableName);

    yield* sql.onDialectOrElse({
      mysql: () => sql`
        CREATE TABLE IF NOT EXISTS ${table} (
          id VARCHAR(768) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
          chunk_index BIGINT NOT NULL,
          value LONGBLOB NOT NULL,
          PRIMARY KEY (id, chunk_index)
        )
      `,
      pg: () => sql`
        CREATE TABLE IF NOT EXISTS ${table} (
          id TEXT COLLATE "C" NOT NULL,
          chunk_index BIGINT NOT NULL,
          value BYTEA NOT NULL,
          PRIMARY KEY (id, chunk_index)
        )
      `,
      mssql: () => sql`
        IF OBJECT_ID(${tableName}, 'U') IS NULL
        CREATE TABLE ${table} (
          id VARCHAR(892) COLLATE Latin1_General_100_BIN2 NOT NULL,
          chunk_index BIGINT NOT NULL,
          value VARBINARY(MAX) NOT NULL,
          PRIMARY KEY (id, chunk_index)
        )
      `,
      orElse: () => sql`
        CREATE TABLE IF NOT EXISTS ${table} (
          id TEXT NOT NULL,
          chunk_index INTEGER NOT NULL,
          value BLOB NOT NULL,
          PRIMARY KEY (id, chunk_index)
        )
      `,
    });

    const upsert = sql.onDialectOrElse({
      mysql: () => (id: string, index: number, value: Uint8Array) =>
        sql`
          INSERT INTO ${table} (id, chunk_index, value) VALUES (${id}, ${index}, ${value})
          ON DUPLICATE KEY UPDATE value = VALUES(value)
        `,
      mssql: () => (id: string, index: number, value: Uint8Array) =>
        sql`
          MERGE ${table} WITH (HOLDLOCK) AS target
          USING (SELECT ${id} AS id, ${index} AS chunk_index, ${value} AS value) AS source
          ON target.id = source.id AND target.chunk_index = source.chunk_index
          WHEN MATCHED THEN UPDATE SET value = source.value
          WHEN NOT MATCHED THEN INSERT (id, chunk_index, value)
            VALUES (source.id, source.chunk_index, source.value);
        `,
      orElse: () => (id: string, index: number, value: Uint8Array) =>
        sql`
          INSERT INTO ${table} (id, chunk_index, value) VALUES (${id}, ${index}, ${value})
          ON CONFLICT (id, chunk_index) DO UPDATE SET value = excluded.value
        `,
    });

    const selectRange = sql.onDialectOrElse({
      mssql: () => (start: number, size: number) =>
        sql`DATALENGTH(value) AS total, SUBSTRING(value, ${start}, ${size}) AS value`,
      orElse: () => (start: number, size: number) =>
        sql`length(value) AS total, substr(value, ${start}, ${size}) AS value`,
    });

    const chunks = Chunked.make<SqlError.SqlError>(
      {
        read: (key, index, offset, size) =>
          sql<ChunkRow>`
            SELECT ${selectRange(offset + 1, size)} FROM ${table}
            WHERE id = ${encodeURIComponent(key)} AND chunk_index = ${index}
          `.pipe(
            Effect.map(([row]) =>
              row === undefined ? undefined : { length: Number(row.total), value: row.value },
            ),
          ),
        set: (key, index, value) =>
          upsert(encodeURIComponent(key), index, value).pipe(Effect.asVoid),
        truncate: (key, count) =>
          sql`DELETE FROM ${table} WHERE id = ${encodeURIComponent(key)} AND chunk_index >= ${count}`.pipe(
            Effect.asVoid,
          ),
        withTransaction: (key, effect) =>
          effect.pipe(
            sql.withTransaction,
            Effect.mapError((error) =>
              SqlError.isSqlError(error) ? fromError(key)(error) : error,
            ),
          ),
      },
      options?.chunkSize,
      fromError,
      notFound,
    );

    const metadata = sql`chunk_index = ${Chunked.metadataIndex}`;
    const mapError = (key?: string) => Effect.mapError(fromError(key));

    return {
      ...chunks,
      remove: (key) =>
        sql`DELETE FROM ${table} WHERE id = ${encodeURIComponent(key)}`.pipe(
          mapError(key),
          Effect.asVoid,
        ),
      clear: sql`DELETE FROM ${table}`.pipe(mapError(), Effect.asVoid),
      clearPrefix: (prefix) => {
        const start = encodeURIComponent(prefix);
        const end = `${start}\x7f`;

        return sql`DELETE FROM ${table} WHERE id >= ${start} AND id < ${end}`.pipe(
          mapError(prefix),
          Effect.asVoid,
        );
      },
      keys: sql<{ id: string }>`SELECT id FROM ${table} WHERE ${metadata}`.pipe(
        mapError(),
        Effect.map((rows) => rows.map((row) => decodeURIComponent(row.id))),
      ),
      size: sql<{ count: number }>`SELECT COUNT(*) AS count FROM ${table} WHERE ${metadata}`.pipe(
        mapError(),
        Effect.map(([row]) => Number(row.count)),
      ),
      has: (key) =>
        sql`SELECT 1 FROM ${table} WHERE id = ${encodeURIComponent(key)} AND ${metadata}`.pipe(
          mapError(key),
          Effect.map((rows) => rows.length > 0),
        ),
      isEmpty: sql`SELECT 1 WHERE EXISTS (SELECT 1 FROM ${table} WHERE ${metadata})`.pipe(
        mapError(),
        Effect.map((rows) => rows.length === 0),
      ),
    };
  });
