import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import { Clock, Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql/SqlClient";

const initialize = Effect.fnUntraced(function* (sql: SqlClient) {
  yield* sql`CREATE TABLE entry (
    path TEXT PRIMARY KEY, parent TEXT, type TEXT NOT NULL, body TEXT UNIQUE,
    size INTEGER NOT NULL DEFAULT 0, modified INTEGER NOT NULL,
    lines INTEGER NOT NULL DEFAULT 0, partial INTEGER NOT NULL DEFAULT 0,
    CHECK ((type = 'file' AND body IS NOT NULL) OR (type = 'directory' AND body IS NULL))
  ) WITHOUT ROWID`;
  yield* sql`CREATE INDEX children ON entry(parent, path)`;
  yield* sql`INSERT INTO entry (path, type, modified) VALUES ('/', 'directory', ${yield* Clock.currentTimeMillis})`;
  yield* sql`CREATE TABLE object (
    key BLOB PRIMARY KEY, body TEXT NOT NULL UNIQUE, size INTEGER NOT NULL, modified INTEGER NOT NULL
  ) WITHOUT ROWID`;
  yield* sql`CREATE TABLE block (
    body TEXT NOT NULL, start INTEGER NOT NULL, firstLine INTEGER NOT NULL DEFAULT 1,
    fragment INTEGER NOT NULL DEFAULT 0, data BLOB NOT NULL, PRIMARY KEY (body, start)
  ) WITHOUT ROWID`;
  yield* sql`CREATE TRIGGER remove_file AFTER DELETE ON entry WHEN OLD.body IS NOT NULL
    BEGIN DELETE FROM block WHERE body = OLD.body; END`;
  yield* sql`CREATE TRIGGER remove_object AFTER DELETE ON object
    BEGIN DELETE FROM block WHERE body = OLD.body; END`;
});

export const open = Effect.gen(function* () {
  const prefix = join(tmpdir(), "memenv-");

  const directory = yield* Effect.acquireRelease(
    Effect.tryPromise(() => mkdtemp(prefix)),
    (path) => Effect.promise(() => rm(path, { force: true, recursive: true })),
  );

  const context = yield* SqliteClient.layer({ filename: join(directory, "db") }).pipe(Layer.build);
  const sql = Context.get(context, SqlClient);

  yield* initialize(sql).pipe(sql.withTransaction);

  return sql;
});
