import { Context, Effect, Layer } from "effect";
import type { Scope } from "effect/Scope";

import { type ObjectStorageError } from "#/ObjectStorageEnv.ts";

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

export const layer: Layer.Layer<ObjectStorageWriteEnv> = Layer.effect(
  ObjectStorageWriteEnv,
  Effect.die("Not implemented"),
);
