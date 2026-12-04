import { Context, Data, Effect, Formatter, Layer, PlatformError, FileSystem } from "effect";

import { type Bytes, type BytesSink } from "#/Bytes.ts";

export interface ByteStore {
  readonly get: (key: string) => Effect.Effect<Bytes<ByteStoreError>, ByteStoreError>;

  readonly write: (key: string) => BytesSink<ByteStoreError>;

  readonly set: (key: string, value: Uint8Array) => Effect.Effect<void, ByteStoreError>;

  readonly remove: (key: string) => Effect.Effect<void, ByteStoreError>;

  readonly clear: Effect.Effect<void, ByteStoreError>;

  readonly clearPrefix: (prefix: string) => Effect.Effect<void, ByteStoreError>;

  readonly size: Effect.Effect<number, ByteStoreError>;

  readonly keys: Effect.Effect<ReadonlyArray<string>, ByteStoreError>;

  readonly has: (key: string) => Effect.Effect<boolean, ByteStoreError>;

  readonly isEmpty: Effect.Effect<boolean, ByteStoreError>;
}

export const ByteStore = Context.Service<ByteStore, ByteStore>()("@trajs/bytes/ByteStore");

export class ByteStoreError extends Data.TaggedError("ByteStoreError")<{
  key: string;
  cause: unknown;
}> {
  static readonly from = (key: string) => (cause: unknown) => new ByteStoreError({ key, cause });

  override get message(): string {
    return `Failed to read or write '${this.key}': ${Formatter.format(this.cause)}`;
  }
}

export const layerMemory: Layer.Layer<ByteStore, never> = Layer.effect(
  ByteStore,
  Effect.die(new Error("Not implemented")),
);

export const layerFileSystem = (
  _root: string,
): Layer.Layer<ByteStore, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Layer.effect(ByteStore, Effect.die(new Error("Not implemented")));

export const layerTempFileSystem = (
  _prefix: string,
): Layer.Layer<ByteStore, PlatformError.PlatformError, FileSystem.FileSystem> =>
  Layer.effect(ByteStore, Effect.die(new Error("Not implemented")));
