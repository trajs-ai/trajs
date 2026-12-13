import { VersionedSchema } from "@trajs/utils";
import { DateTime, Effect, Schema, SchemaIssue, SchemaTransformation } from "effect";
import * as uuid from "uuid";

export const Uuid = Schema.String.pipe(Schema.withConstructorDefault(Effect.sync(() => uuid.v7())));

const bytes = (length: number) => Schema.Uint8Array.check(Schema.isBetweenLength(length, length));

export const UuidByte = bytes(16).pipe(
  Schema.withConstructorDefault(Effect.sync(() => uuid.parse(uuid.v7()))),
);

export const UuidFromByte = UuidByte.pipe(
  Schema.decodeTo(
    Uuid,
    SchemaTransformation.transformEffect<string, Uint8Array>({
      decode: (bytes, options) =>
        Effect.try({
          try: () => uuid.stringify(bytes),
          catch: () =>
            new SchemaIssue.InvalidValue({ expected: "valid UUID bytes" }, bytes, options),
        }),
      encode: (id, options) =>
        Effect.try({
          try: () => uuid.parse(id),
          catch: () => new SchemaIssue.InvalidValue({ expected: "a valid UUID" }, id, options),
        }),
    }),
  ),
);

export const TimestampString = Schema.DateTimeUtcFromString.pipe(
  Schema.withConstructorDefault(DateTime.now),
);

export const TimestampInt = Schema.DateTimeUtcFromMillis.pipe(
  Schema.withConstructorDefault(DateTime.now),
);

// A payload that declares no fields still states its version, which a
// constructor default fills in for callers with nothing else to say.
export const Empty = Schema.Struct({ version: Schema.tag("1") }).pipe(VersionedSchema.make);
