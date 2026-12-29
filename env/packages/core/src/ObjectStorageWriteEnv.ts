import { Context, type Effect } from "effect";
import type { Scope } from "effect/Scope";

import type { ObjectStorageError } from "#/ObjectStorageEnv.ts";

export interface ObjectWriter {
  readonly write: (data: Uint8Array) => Effect.Effect<void, ObjectStorageError>;

  readonly close: Effect.Effect<void, ObjectStorageError>;
}

export interface ObjectStorageWriteEnv {
  readonly open: (key: string) => Effect.Effect<ObjectWriter, ObjectStorageError, Scope>;
}

export const ObjectStorageWriteEnv = Context.Service<ObjectStorageWriteEnv, ObjectStorageWriteEnv>(
  "@trajs/env/ObjectStorageWriteEnv",
);
