import { Effect, Result, Schema, SchemaIssue } from "effect";
import * as SchemaBinary from "effect/encoding/SchemaBinary";

export * from "effect/encoding/SchemaBinary";

export type ConsumeResult<S extends Schema.Constraint> = Readonly<{
  decoded: S["Type"];
  leftover: Uint8Array;
}>;

type FrameInput = number | bigint | Uint8Array;

const invalidFrame = (
  expected: string,
  input: FrameInput,
): Result.Result<never, Schema.SchemaError> =>
  Result.fail(new Schema.SchemaError(new SchemaIssue.InvalidValue({ expected }, input)));

const frameEnd = (bytes: Uint8Array): Result.Result<number, Schema.SchemaError> => {
  let length = 0n;

  for (const [index, byte] of bytes.entries()) {
    if (index === 10) return invalidFrame("uvarint", bytes.subarray(0, 10));

    length |= BigInt(byte & 0x7f) << BigInt(index * 7);

    if ((byte & 0x80) !== 0) continue;

    if (length === 0n) return invalidFrame("nonzero frame length", 0);

    if (length > BigInt(Number.MAX_SAFE_INTEGER)) {
      return invalidFrame("safe integer length", length);
    }

    const end = index + 1 + Number(length);

    if (end > bytes.length) return invalidFrame("complete value", bytes);

    return Result.succeed(end);
  }

  return invalidFrame("complete value", bytes);
};

export const consume = <S extends Schema.Constraint>(schema: S) => {
  const codec = SchemaBinary.toCodec(schema);

  return (
    bytes: Uint8Array,
  ): Effect.Effect<ConsumeResult<S>, Schema.SchemaError, S["DecodingServices"]> =>
    Effect.gen(function* () {
      const end = yield* Effect.fromResult(frameEnd(bytes));
      const decoded = yield* Schema.decodeEffect(codec)(bytes.slice(0, end));

      return { decoded, leftover: bytes.subarray(end) } satisfies ConsumeResult<S>;
    });
};
