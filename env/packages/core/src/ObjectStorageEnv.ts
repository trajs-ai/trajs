import type { Bytes } from "@trajs/bytes";
import { ByteSize, Context, Effect, Formatter, Layer, Schema, Stream } from "effect";

export interface Info {
  readonly size: ByteSize.ByteSize;
  readonly modifiedAt: Date;
}

export interface Entry extends Info {
  readonly key: string;
}

export interface ObjectStorageEnv {
  readonly stat: (key: string) => Effect.Effect<Info, ObjectStorageError>;

  readonly list: (options?: {
    readonly prefix?: string | undefined;
  }) => Stream.Stream<Entry, ObjectStorageError>;

  readonly get: (key: string) => Effect.Effect<Bytes.Bytes<ObjectStorageError>, ObjectStorageError>;

  readonly write: (key: string, data: Uint8Array) => Effect.Effect<void, ObjectStorageError>;

  readonly remove: (key: string) => Effect.Effect<void, ObjectStorageError>;
}

export const ObjectStorageEnv = Context.Service<ObjectStorageEnv, ObjectStorageEnv>()(
  "@trajs/env/ObjectStorageEnv",
);

export const layer: Layer.Layer<ObjectStorageEnv> = Layer.effect(
  ObjectStorageEnv,
  Effect.die("Not implemented"),
);

export class ObjectStorageNotFound extends Schema.TaggedError<
  ObjectStorageNotFound,
  { readonly brand: unique symbol }
>()("ObjectStorageNotFound", {
  key: Schema.String,
}) {
  override get message(): string {
    return `No such object: '${this.key}'`;
  }
}

export class ObjectStorageInvalidKey extends Schema.TaggedError<
  ObjectStorageInvalidKey,
  { readonly brand: unique symbol }
>()("ObjectStorageInvalidKey", {
  key: Schema.String,
}) {
  override get message(): string {
    return `Invalid key: '${this.key}'`;
  }
}

export class ObjectStoragePermissionDenied extends Schema.TaggedError<
  ObjectStoragePermissionDenied,
  { readonly brand: unique symbol }
>()("ObjectStoragePermissionDenied", {
  key: Schema.String,
}) {
  override get message(): string {
    return `Permission denied: '${this.key}'`;
  }
}

export class ObjectStorageFailed extends Schema.TaggedError<
  ObjectStorageFailed,
  { readonly brand: unique symbol }
>()("ObjectStorageFailed", {
  key: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Object storage failed on '${this.key}': ${Formatter.format(this.cause)}`;
  }
}

const ObjectStorageErrorReason = Schema.Union([
  ObjectStorageNotFound,
  ObjectStorageInvalidKey,
  ObjectStoragePermissionDenied,
  ObjectStorageFailed,
]);

export type ObjectStorageErrorReason = typeof ObjectStorageErrorReason.Type;

export class ObjectStorageError extends Schema.TaggedError<
  ObjectStorageError,
  { readonly brand: unique symbol }
>()("ObjectStorageError", {
  reason: ObjectStorageErrorReason,
}) {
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

export const exists = (key: string): Effect.Effect<boolean, ObjectStorageError, ObjectStorageEnv> =>
  ObjectStorageEnv.use((storage) => storage.stat(key)).pipe(
    Effect.as(true),
    Effect.catchReason("ObjectStorageError", "ObjectStorageNotFound", () => Effect.succeed(false)),
  );
