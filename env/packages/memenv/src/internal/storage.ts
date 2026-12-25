import { Context, Effect } from "effect";

import * as FileSystem from "#/internal/file-system.ts";
import * as ObjectStorage from "#/internal/object-storage.ts";
import * as Blocks from "#/internal/storage/blocks.ts";
import * as Database from "#/internal/storage/database.ts";
import * as Entries from "#/internal/storage/entries.ts";
import * as Objects from "#/internal/storage/objects.ts";
import * as Sort from "#/internal/storage/sort.ts";

export type Storage = ReturnType<typeof FileSystem.make> & {
  readonly sort: ReturnType<typeof Sort.make>;
};

export const Storage = Context.Service<Storage, Storage>("@trajs/env-memenv/internal/Storage");

export const open = Effect.gen(function* () {
  const sql = yield* Database.open;
  const blocks = Blocks.make(sql);
  const entries = Entries.make(sql);

  return {
    files: { ...FileSystem.make(entries, blocks, sql.withTransaction), sort: Sort.make(sql) },
    objects: ObjectStorage.make(Objects.make(sql), blocks, sql.withTransaction),
  };
});
