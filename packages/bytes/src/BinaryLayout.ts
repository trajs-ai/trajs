import { Data, Predicate, Record as Records, Schema } from "effect";
import { SchemaBinary } from "effect/encoding";

import * as internal from "#/internal/binary-layout.ts";

/**
 * A byte or element count: either a literal length, or the name of a preceding
 * unsigned numeric field that carries the length.
 */
export type LengthSpec = number | string;

export type BinaryInfo = Data.TaggedEnum<{
  Integer: {
    readonly width: 1 | 2 | 4 | 8 | 16;
  };
  Bits: {
    readonly width: number;
  };
  Bytes: {
    readonly length: LengthSpec;
  };
  Literal: {
    readonly bytes: Uint8Array;
  };
  Array: {
    readonly element: BinaryInfo;
    readonly length: LengthSpec;
  };
  Struct: {
    readonly fields: Readonly<Record<string, BinaryInfo>>;
  };
  Schema: {
    /**
     * Byte length of the embedded value. `undefined` means the value is
     * prefixed with a 4-byte big-endian length.
     */
    readonly length: LengthSpec | undefined;
  };
}>;

declare module "effect/Schema" {
  namespace Annotations {
    interface Annotations {
      readonly [internal.LayoutKey]?: BinaryInfo | undefined;
    }
  }
}

export type BinaryValue =
  | number
  | bigint
  | Uint8Array
  | ReadonlyArray<BinaryValue>
  | { readonly [key: string]: BinaryValue };

export const binary =
  (info: BinaryInfo) =>
  <S extends Schema.Top>(schema: S): S["Rebuild"] =>
    schema.annotate({ [internal.LayoutKey]: info });

export const getBinaryInfo = internal.getBinaryInfo;

const Layout = Data.taggedEnum<BinaryInfo>();

const numberInteger = (width: 1 | 2 | 4): Schema.Codec<number, number> =>
  Schema.Number.pipe(binary(Layout.Integer({ width })));

export const Uint8: Schema.Codec<number, number> = numberInteger(1);

export const Uint16: Schema.Codec<number, number> = numberInteger(2);

export const Uint32: Schema.Codec<number, number> = numberInteger(4);

export const Uint64: Schema.Codec<bigint, bigint> = Schema.BigInt.pipe(
  binary(Layout.Integer({ width: 8 })),
);

export const Uint128: Schema.Codec<bigint, bigint> = Schema.BigInt.pipe(
  binary(Layout.Integer({ width: 16 })),
);

export const Bytes = (length: LengthSpec): Schema.Codec<Uint8Array, Uint8Array> => {
  internal.parseLength(length);

  return Schema.Uint8Array.pipe(binary(Layout.Bytes({ length })));
};

export const Bits = (width: number): Schema.Codec<number, number> => {
  internal.checkBitWidth(width);

  return Schema.Number.pipe(binary(Layout.Bits({ width })));
};

export const Literal = (bytes: Uint8Array): Schema.Codec<Uint8Array, Uint8Array> => {
  if (!Predicate.isUint8Array(bytes)) {
    throw new TypeError("Binary.Literal requires a Uint8Array");
  }

  return Schema.Uint8Array.pipe(binary(Layout.Literal({ bytes: bytes.slice() })));
};

export const LiteralBytes = (
  ...bytes: ReadonlyArray<number>
): Schema.Codec<Uint8Array, Uint8Array> => {
  for (const byte of bytes) {
    if (!Number.isInteger(byte) || byte < 0 || byte > 0xff) {
      throw new RangeError(`Binary.LiteralBytes expects bytes between 0 and 255, received ${byte}`);
    }
  }

  return Literal(Uint8Array.from(bytes));
};

export interface SchemaFieldOptions {
  /**
   * Byte length of the embedded value.
   *
   * A number is a fixed size, while a string names a preceding unsigned numeric
   * field that carries the size. When omitted, the value is prefixed with a
   * 4-byte big-endian length.
   */
  readonly length?: LengthSpec;
}

/**
 * Embeds an arbitrary Effect Schema as a field, encoded with `SchemaBinary`.
 *
 * The returned schema has `Uint8Array` on its encoded side, which is what the
 * binary layer reads and writes. `SchemaBinary` handles the conversion between
 * those bytes and the original schema's value.
 */
export const SchemaField = <A, I, RD, RE>(
  schema: Schema.Codec<A, I, RD, RE>,
  options?: SchemaFieldOptions,
): Schema.Codec<A, Uint8Array, RD, RE> => {
  const length = options?.length === undefined ? undefined : internal.parseLength(options.length);

  return SchemaBinary.toCodec(schema).pipe(binary(Layout.Schema({ length })));
};

export const Struct = <const Fields extends Schema.Struct.Fields>(
  fields: Fields,
): Schema.Struct<Fields> => {
  if (Object.getOwnPropertySymbols(fields).length > 0) {
    throw new TypeError("Binary struct fields require string keys");
  }

  const layouts = Records.map(fields, (field, key) =>
    internal.requireLayout(field, `field '${key}'`),
  );

  return Schema.Struct(fields).pipe(binary(Layout.Struct({ fields: layouts })));
};

export const Array = <Element extends Schema.Constraint>(
  element: Element,
  length: LengthSpec,
): Schema.$Array<Element> => {
  const info = internal.requireLayout(element, "array element");
  internal.parseLength(length);

  return Schema.Array(element).pipe(binary(Layout.Array({ element: info, length })));
};

export const toCodec = <A, I extends BinaryValue, RD, RE>(
  schema: Schema.Codec<A, I, RD, RE>,
): Schema.Codec<A, Uint8Array, RD, RE> => {
  const info = getBinaryInfo(schema);

  if (info === undefined) {
    throw new TypeError(
      "Binary.toCodec requires an explicit layout. For ordinary schemas, use SchemaBinary.toCodec from effect/encoding.",
    );
  }

  const wireSchema: Schema.Codec<A, BinaryValue, RD, RE> = schema;

  return Schema.Uint8Array.pipe(Schema.decodeTo(wireSchema, internal.wire(info)));
};

export const byteLength = <A, I extends BinaryValue>(
  schema: Schema.Codec<A, I>,
  value: A,
): number => Schema.encodeSync(toCodec(schema))(value).byteLength;

export const frameLength = internal.frameLength;

export const decodeTo =
  <A, B, RD = never, RE = never>(target: Schema.Codec<A, B, RD, RE>) =>
  <C extends B, D, RD2 = never, RE2 = never>(
    field: Schema.Codec<C, D, RD2, RE2>,
  ): Schema.Codec<A, D, RD | RD2, RE | RE2> => {
    const info = internal.requireLayout(field, "field");

    return field.pipe(Schema.decodeTo(target), binary(info));
  };
