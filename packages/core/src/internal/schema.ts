import { DateTime, Effect, Schema, SchemaTransformation } from "effect";
import * as uuid from "uuid";

export const Uuid = Schema.String.pipe(Schema.withConstructorDefault(Effect.sync(() => uuid.v7())));

const bytes = (length: number) => Schema.Uint8Array.check(Schema.isBetweenLength(length, length));

export const UuidByte = bytes(16).pipe(
  Schema.withConstructorDefault(Effect.sync(() => uuid.parse(uuid.v7()))),
);

export const UuidFromByte = UuidByte.pipe(
  Schema.decodeTo(
    Uuid,
    SchemaTransformation.transform<string, Uint8Array>({
      decode: uuid.stringify,
      encode: uuid.parse,
    }),
  ),
);

export const TimestampString = Schema.DateTimeUtcFromString.pipe(
  Schema.withConstructorDefault(DateTime.now),
);

export const TimestampInt = Schema.DateTimeUtcFromMillis.pipe(
  Schema.withConstructorDefault(DateTime.now),
);

export const Empty = Schema.Struct({}).pipe(Schema.withConstructorDefault(Effect.succeed({})));
