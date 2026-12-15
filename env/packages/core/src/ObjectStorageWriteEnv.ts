import { Context, Effect, Layer } from "effect";
import type { Scope } from "effect/Scope";

import { type ObjectStorageError } from "#/ObjectStorageEnv.ts";

export interface ObjectWriter {
  readonly write: (data: Uint8Array) => Effect.Effect<void, ObjectStorageError>;

  readonly close: Effect.Effect<void, ObjectStorageError>;
}

export interface ObjectStorageWrite {
  readonly open: (key: string) => Effect.Effect<ObjectWriter, ObjectStorageError, Scope>;
}

export const ObjectStorageWrite = Context.Service<ObjectStorageWrite, ObjectStorageWrite>(
  "@trajs/env/ObjectStorageWrite",
);

export const layer: Layer.Layer<ObjectStorageWrite> = Layer.effect(
  ObjectStorageWrite,
  Effect.die("Not implemented"),
);
