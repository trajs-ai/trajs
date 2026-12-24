/**
 * Binary layouts declared on `Schema` values and compiled into codecs.
 *
 * A layout states the width and order of each field. {@link toCodec} compiles
 * one into a `Uint8Array` codec, {@link Struct} and {@link Array} build
 * composite layouts, and {@link SchemaField} embeds an ordinary schema as a
 * framed field.
 *
 * @stability stable
 */
import { Data, Predicate, Record as Records, Schema } from "effect";
import { SchemaBinary } from "effect/encoding";

import * as internal from "#/internal/binary-layout.ts";

/**
 * Length of a layout field, either a fixed count or the name of an earlier
 * field that carries the count.
 *
 * **Details**
 *
 * A name resolves to an earlier {@link Bits} or 1-, 2-, or 4-byte integer field
 * in scope, which may be a field of an enclosing struct. A reference to any
 * other field fails when the layout is compiled.
 *
 * @stability stable
 * @category models
 */
export type LengthSpec = number | string;

/**
 * Description of one binary layout, attached to a schema through {@link binary}.
 *
 * **Details**
 *
 * Integers are unsigned and big-endian, and `Bits` fields pack from the most
 * significant bit. `Literal` must equal `bytes` in both directions, and
 * `Schema` holds a frame produced by `SchemaBinary`.
 *
 * @stability stable
 * @category models
 */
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
  Schema: {};
}>;

declare module "effect/Schema" {
  namespace Annotations {
    interface Annotations {
      readonly [internal.LayoutKey]?: BinaryInfo | undefined;
    }
  }
}

/**
 * Value a layout reads and writes, covering integers, byte arrays, and nested
 * arrays and records.
 *
 * @stability stable
 * @category models
 */
export type BinaryValue =
  | number
  | bigint
  | Uint8Array
  | ReadonlyArray<BinaryValue>
  | { readonly [key: string]: BinaryValue };

/**
 * Attaches a {@link BinaryInfo} layout to a schema.
 *
 * @stability stable
 * @category annotations
 */
export const binary =
  (info: BinaryInfo) =>
  <S extends Schema.Top>(schema: S): S["Rebuild"] =>
    schema.annotate({ [internal.LayoutKey]: info });

/**
 * Returns the layout annotated on a schema, or `undefined` when it has none.
 *
 * @see {@link binary} for attaching a layout
 * @stability stable
 * @category getters
 */
export const getBinaryInfo = internal.getBinaryInfo;

const Layout = Data.taggedEnum<BinaryInfo>();

const numberInteger = (width: 1 | 2 | 4): Schema.Codec<number, number> =>
  Schema.Finite.pipe(binary(Layout.Integer({ width })));

/**
 * Schema for an unsigned 8-bit integer.
 *
 * @stability stable
 * @category schemas
 */
export const Uint8: Schema.Codec<number, number> = numberInteger(1);

/**
 * Schema for an unsigned 16-bit integer.
 *
 * @stability stable
 * @category schemas
 */
export const Uint16: Schema.Codec<number, number> = numberInteger(2);

/**
 * Schema for an unsigned 32-bit integer.
 *
 * @stability stable
 * @category schemas
 */
export const Uint32: Schema.Codec<number, number> = numberInteger(4);

/**
 * Schema for an unsigned 64-bit integer.
 *
 * @stability stable
 * @category schemas
 */
export const Uint64: Schema.Codec<bigint, bigint> = Schema.BigInt.pipe(
  binary(Layout.Integer({ width: 8 })),
);

/**
 * Schema for an unsigned 128-bit integer.
 *
 * @stability stable
 * @category schemas
 */
export const Uint128: Schema.Codec<bigint, bigint> = Schema.BigInt.pipe(
  binary(Layout.Integer({ width: 16 })),
);

/**
 * Schema for a byte array with the count a {@link LengthSpec} gives.
 *
 * **Details**
 *
 * The wire carries the bytes alone. Encoding rejects a value of another length.
 *
 * @stability stable
 * @category constructors
 */
export const Bytes = (length: LengthSpec): Schema.Codec<Uint8Array, Uint8Array> => {
  internal.parseLength(length);

  return Schema.Uint8Array.pipe(binary(Layout.Bytes({ length })));
};

/**
 * Schema for an unsigned bit field between 1 and 32 bits wide.
 *
 * **Gotchas**
 *
 * Bits pack continuously across bytes, so a field that reads bytes fails after
 * one unless the bit position is byte aligned.
 *
 * @stability stable
 * @category constructors
 */
export const Bits = (width: number): Schema.Codec<number, number> => {
  internal.checkBitWidth(width);

  return Schema.Finite.pipe(binary(Layout.Bits({ width })));
};

/**
 * Schema for a fixed byte sequence that must appear verbatim.
 *
 * **Details**
 *
 * Both directions reject input that differs from `bytes`. The layout copies
 * `bytes` when created, so later mutations do not change it.
 *
 * @stability stable
 * @category constructors
 */
export const Literal = (bytes: Uint8Array): Schema.Codec<Uint8Array, Uint8Array> => {
  if (!Predicate.isUint8Array(bytes)) {
    throw new TypeError("Binary.Literal requires a Uint8Array");
  }

  return Schema.Uint8Array.pipe(binary(Layout.Literal({ bytes: bytes.slice() })));
};

/**
 * Schema for a fixed byte sequence written as individual byte values.
 *
 * **Gotchas**
 *
 * Each argument must be an integer from 0 to 255.
 *
 * @see {@link Literal} for a sequence given as one array
 * @stability stable
 * @category constructors
 */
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

/**
 * Embeds an ordinary schema as a framed field.
 *
 * **Details**
 *
 * The field holds the `SchemaBinary` encoding of `schema`, which prefixes the
 * payload with its length.
 *
 * @stability stable
 * @category constructors
 */
export const SchemaField = <A, I, RD, RE>(
  schema: Schema.Codec<A, I, RD, RE>,
): Schema.Codec<A, Uint8Array, RD, RE> =>
  SchemaBinary.toCodec(schema).pipe(binary(Layout.Schema()));

/**
 * Builds a struct layout from field schemas.
 *
 * **Details**
 *
 * Fields are written in declaration order.
 *
 * **Gotchas**
 *
 * Every field needs a layout, so an ordinary schema must be wrapped with
 * {@link SchemaField}. Symbol keys are rejected.
 *
 * @stability stable
 * @category constructors
 */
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

/**
 * Builds an array layout whose elements share one layout and count.
 *
 * **Details**
 *
 * `length` gives the element count as a number or as the name of an earlier
 * field. Encoding rejects an array of another length.
 *
 * **Gotchas**
 *
 * The element needs a layout, so an ordinary schema must be wrapped with
 * {@link SchemaField}.
 *
 * @stability stable
 * @category constructors
 */
export const Array = <Element extends Schema.Constraint>(
  element: Element,
  length: LengthSpec,
): Schema.$Array<Element> => {
  const info = internal.requireLayout(element, "array element");
  internal.parseLength(length);

  return Schema.Array(element).pipe(binary(Layout.Array({ element: info, length })));
};

/**
 * Compiles a schema's layout into a codec between values and bytes.
 *
 * **Gotchas**
 *
 * A schema without a layout is rejected. Decoding ignores bytes that follow the
 * layout.
 *
 * **Example** (Sizing a field from an earlier one)
 *
 * ```ts
 * import { BytesLayout } from "@trajs/bytes";
 * import { Schema } from "effect";
 *
 * const Message = BytesLayout.Struct({
 *   size: BytesLayout.Uint8,
 *   body: BytesLayout.Bytes("size"),
 * });
 * const codec = BytesLayout.toCodec(Message);
 *
 * const bytes = Schema.encodeSync(codec)({ size: 2, body: Uint8Array.of(7, 8) });
 * Array.from(bytes) // => [2, 7, 8]
 *
 * const decoded = Schema.decodeSync(codec)(bytes);
 * decoded.size // => 2
 * Array.from(decoded.body) // => [7, 8]
 * ```
 *
 * @stability stable
 * @category constructors
 */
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

/**
 * Returns the number of bytes a value encodes to.
 *
 * @stability stable
 * @category getters
 */
export const byteLength = <A, I extends BinaryValue>(
  schema: Schema.Codec<A, I>,
  value: A,
): number => Schema.encodeSync(toCodec(schema))(value).byteLength;

/**
 * Reads an unsigned length prefix at `offset` using a schema's layout.
 *
 * **Details**
 *
 * Returns `undefined` unless the schema is a 1-, 2-, or 4-byte integer layout
 * and `offset` leaves enough bytes.
 *
 * **Example** (Reading a length prefix)
 *
 * ```ts
 * import { BytesLayout } from "@trajs/bytes";
 *
 * BytesLayout.frameLength(Uint8Array.of(0, 7), 0, BytesLayout.Uint16) // => 7
 * BytesLayout.frameLength(Uint8Array.of(7), 0, BytesLayout.Uint16) // => undefined
 * ```
 *
 * @stability stable
 * @category getters
 */
export const frameLength = internal.frameLength;

/**
 * Applies a target schema to the decoded value of a layout field.
 *
 * **When to use**
 *
 * Use when a fixed-width field needs validation or branding on its decoded
 * value.
 *
 * **Details**
 *
 * The layout comes from `field`, so the bytes keep that field's wire form.
 *
 * **Example** (Restricting a fixed-width field)
 *
 * ```ts
 * import { BytesLayout } from "@trajs/bytes";
 * import { Schema } from "effect";
 *
 * const Port = Schema.Finite.check(Schema.isBetween({ minimum: 1, maximum: 65535 }));
 * const Header = BytesLayout.toCodec(
 *   BytesLayout.Struct({ port: BytesLayout.decodeTo(Port)(BytesLayout.Uint16) }),
 * );
 *
 * const bytes = Schema.encodeSync(Header)({ port: 8080 });
 * Array.from(bytes) // => [31, 144]
 * Schema.decodeSync(Header)(bytes) // => { port: 8080 }
 * ```
 *
 * @stability stable
 * @category transforming
 */
export const decodeTo =
  <A, B, RD = never, RE = never>(target: Schema.Codec<A, B, RD, RE>) =>
  <C extends B, D, RD2 = never, RE2 = never>(
    field: Schema.Codec<C, D, RD2, RE2>,
  ): Schema.Codec<A, D, RD | RD2, RE | RE2> => {
    const info = internal.requireLayout(field, "field");

    return field.pipe(Schema.decodeTo(target), binary(info));
  };
