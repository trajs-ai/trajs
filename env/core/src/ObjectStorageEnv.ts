import { type Bytes } from "@trajs/bytes";
import { ByteSize, Context, Data, Effect, Formatter, Layer, Stream } from "effect";

export interface Info {
  readonly size: ByteSize.ByteSize;
  readonly modifiedAt: Date;
}

export interface Entry extends Info {
  readonly key: string;
}

// Keys name objects in one flat keyspace. A `/` is part of the name, not a
// directory, so only a prefix groups keys.
export interface ObjectStorage {
  readonly stat: (key: string) => Effect.Effect<Info, ObjectStorageError>;

  readonly list: (options?: {
    readonly prefix?: string | undefined;
  }) => Stream.Stream<Entry, ObjectStorageError>;

  readonly get: (key: string) => Effect.Effect<Bytes.Bytes<ObjectStorageError>, ObjectStorageError>;

  // A write replaces whatever the key held.
  readonly write: (key: string) => Bytes.BytesSink<ObjectStorageError>;

  // Removing a key that names no object succeeds, since the object is absent
  // either way.
  readonly remove: (key: string) => Effect.Effect<void, ObjectStorageError>;
}

export const ObjectStorage = Context.Service<ObjectStorage, ObjectStorage>()(
  "@trajs/env/ObjectStorage",
);

// The host holds the objects, so its layer comes from a platform.
export const layer: Layer.Layer<ObjectStorage> = Layer.effect(
  ObjectStorage,
  Effect.die("Not implemented"),
);

export class ObjectStorageNotFound extends Data.TaggedError("ObjectStorageNotFound")<{
  readonly key: string;
}> {
  override get message(): string {
    return `No such object: '${this.key}'`;
  }
}

export class ObjectStorageInvalidKey extends Data.TaggedError("ObjectStorageInvalidKey")<{
  readonly key: string;
}> {
  override get message(): string {
    return `Invalid key: '${this.key}'`;
  }
}

export class ObjectStoragePermissionDenied extends Data.TaggedError(
  "ObjectStoragePermissionDenied",
)<{
  readonly key: string;
}> {
  override get message(): string {
    return `Permission denied: '${this.key}'`;
  }
}

// The storage failed for a reason the abstraction does not name.
export class ObjectStorageFailed extends Data.TaggedError("ObjectStorageFailed")<{
  readonly key: string;
  readonly cause: unknown;
}> {
  override get message(): string {
    return `Object storage failed on '${this.key}': ${Formatter.format(this.cause)}`;
  }
}

export type ObjectStorageErrorReason =
  | ObjectStorageNotFound
  | ObjectStorageInvalidKey
  | ObjectStoragePermissionDenied
  | ObjectStorageFailed;

export class ObjectStorageError extends Data.TaggedError("ObjectStorageError")<{
  readonly reason: ObjectStorageErrorReason;
}> {
  static readonly notFound = (key: string) =>
    new ObjectStorageError({ reason: new ObjectStorageNotFound({ key }) });

  static readonly invalidKey = (key: string) =>
    new ObjectStorageError({ reason: new ObjectStorageInvalidKey({ key }) });

  static readonly permissionDenied = (key: string) =>
    new ObjectStorageError({ reason: new ObjectStoragePermissionDenied({ key }) });

  static readonly failed = (key: string, cause: unknown) =>
    new ObjectStorageError({ reason: new ObjectStorageFailed({ key, cause }) });

  override get message(): string {
    return this.reason.message;
  }
}

// A key is absent when a stat states it is not found, and any other failure is
// still an error.
export const exists = (key: string): Effect.Effect<boolean, ObjectStorageError, ObjectStorage> =>
  ObjectStorage.use((storage) => storage.stat(key)).pipe(
    Effect.as(true),
    Effect.catchReason("ObjectStorageError", "ObjectStorageNotFound", () => Effect.succeed(false)),
  );

// The bytes are written as one chunk, for a caller that holds them all.
export const put = (
  key: string,
  data: Uint8Array,
): Effect.Effect<void, ObjectStorageError, ObjectStorage> =>
  ObjectStorage.use((storage) => Stream.run(Stream.make(data), storage.write(key))).pipe(
    Effect.asVoid,
  );
