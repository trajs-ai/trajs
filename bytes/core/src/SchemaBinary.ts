import { Effect, Result, Schema, SchemaIssue } from "effect";
import * as SchemaBinary from "effect/encoding/SchemaBinary";

export type ConsumeResult<S extends Schema.Constraint> = Readonly<{
  decoded: S["Type"];
  leftover: Uint8Array;
}>;

const invalidLength = (expected: string, bytes: Uint8Array, offset = 0) =>
  Result.fail(
    new Schema.SchemaError(new SchemaIssue.InvalidValue({ expected }, bytes.subarray(offset))),
  );

export const frameLength = (
  bytes: Uint8Array,
  offset = 0,
): Result.Result<number, Schema.SchemaError> => {
  if (!Number.isSafeInteger(offset) || offset < 0)
    return invalidLength("valid frame offset", bytes);
  let length = 0;
  let scale = 1;

  for (let i = offset; i < offset + 10; i++) {
    if (i >= bytes.length) return invalidLength("complete value", bytes, offset);
    const byte = bytes[i];
    length += (byte & 0x7f) * scale;

    if (byte < 0x80) {
      if (length === 0) return invalidLength("nonzero frame length", bytes, offset);

      if (!Number.isSafeInteger(length)) return invalidLength("safe integer length", bytes, offset);

      if (length > bytes.length - i - 1) return invalidLength("complete value", bytes, offset);

      return Result.succeed(i + 1 - offset + length);
    }

    scale *= 128;
  }

  return invalidLength("uvarint", bytes, offset);
};

export const frameOffsets = (
  bytes: Uint8Array,
  count: number,
): Result.Result<Uint32Array, Schema.SchemaError> => {
  if (bytes.length > 0xffff_ffff) return invalidLength("32-bit frame offsets", bytes);

  if (!Number.isInteger(count) || count < 0 || count > Math.floor(bytes.length / 2))
    return invalidLength("valid frame count", bytes);
  const offsets = new Uint32Array(count + 1);
  let offset = 0;

  for (let i = 1; i <= count; i++) {
    const size = frameLength(bytes, offset);

    if (Result.isFailure(size)) return Result.fail(size.failure);
    offset += size.success;
    offsets[i] = offset;
  }

  return offset === bytes.length
    ? Result.succeed(offsets)
    : invalidLength("no leftover bytes", bytes, offset);
};

export const consume = <S extends Schema.Constraint>(schema: S) => {
  const decode = Schema.decodeUnknownEffect(SchemaBinary.toCodec(schema));

  return (
    bytes: Uint8Array,
  ): Effect.Effect<ConsumeResult<S>, Schema.SchemaError, S["DecodingServices"]> =>
    Effect.gen(function* () {
      const end = yield* Effect.fromResult(frameLength(bytes));
      const decoded = yield* decode(bytes.subarray(0, end));

      return { decoded, leftover: bytes.subarray(end) } satisfies ConsumeResult<S>;
    });
};
