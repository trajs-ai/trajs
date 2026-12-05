import {
  Array as Arr,
  Effect,
  Function,
  Match,
  Predicate,
  Record as Records,
  Schema,
  SchemaAST,
  SchemaGetter,
  SchemaIssue,
} from "effect";

import type { BinaryInfo, BinaryValue, LengthSpec } from "#/BinaryLayout.ts";

export const LayoutKey = "~trajs/bytes/BinaryLayout/layout";

export function getBinaryInfo({ ast }: Schema.Constraint): BinaryInfo | undefined {
  // Adding a check changes the target of annotate(), but does not change the wire layout.
  if (ast.checks) {
    for (let i = ast.checks.length - 1; i >= 0; i--) {
      const layout = ast.checks[i].annotations?.[LayoutKey];

      if (layout !== undefined) return layout;
    }
  }

  return ast.annotations?.[LayoutKey];
}

export function requireLayout(schema: Schema.Constraint, name: string): BinaryInfo {
  const info = getBinaryInfo(schema);

  if (info === undefined) {
    throw new TypeError(
      `Missing binary layout for ${name}. Use BinaryLayout.SchemaField to embed an ordinary schema, or annotate it with BinaryLayout.binary.`,
    );
  }

  return info;
}

export function parseLength(spec: LengthSpec): LengthSpec {
  if (Predicate.isNumber(spec)) {
    if (!Number.isSafeInteger(spec) || spec < 0) {
      throw new RangeError(`Invalid binary length: ${spec}`);
    }

    return spec;
  }

  if (Predicate.isString(spec) && spec.length > 0) return spec;

  throw new RangeError(`Invalid binary length: ${String(spec)}`);
}

export function checkBitWidth(width: number): void {
  if (!Number.isInteger(width) || width < 1 || width > 32) {
    throw new RangeError(`Expected a bit width between 1 and 32, received ${width}`);
  }
}

abstract class Cursor {
  readonly path: Array<string | number> = [];
  readonly lengths: Array<number> = [];
  position = 0;
  view: DataView;

  constructor(
    public bytes: Uint8Array,
    readonly options: SchemaAST.ParseOptions,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  abstract ensure(end: number): void;

  takeBits(width: number): number {
    const start = this.position;
    const end = start + width;
    this.ensure(Math.ceil(end / 8));
    this.position = end;

    return start;
  }

  takeBytes(length: number): number {
    if (this.position % 8 !== 0) this.fail("Expected a byte boundary");

    return this.takeBits(length * 8) / 8;
  }

  fail(message: string, input?: BinaryValue): never {
    const issue = new SchemaIssue.InvalidValue(
      { message: `${message} at bit ${this.position}` },
      input,
      this.options,
    );

    throw this.path.length === 0 ? issue : new SchemaIssue.Pointer(this.path.slice(), issue);
  }
}

class Reader extends Cursor {
  ensure(end: number): void {
    if (end > this.bytes.length) this.fail("Unexpected end of binary input");
  }
}

class Writer extends Cursor {
  constructor(options: SchemaAST.ParseOptions) {
    super(new Uint8Array(32), options);
  }

  ensure(end: number): void {
    if (end <= this.bytes.length) return;

    const bytes = new Uint8Array(Math.max(end, this.bytes.length * 2));
    bytes.set(this.bytes);
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer);
  }

  finish(): Uint8Array {
    return this.bytes.slice(0, Math.ceil(this.position / 8));
  }
}

interface Field {
  readonly read: (reader: Reader) => BinaryValue;
  readonly write: (writer: Writer, value: BinaryValue) => void;
}

const numberAccess = {
  1: { read: "getUint8", write: "setUint8" },
  2: { read: "getUint16", write: "setUint16" },
  4: { read: "getUint32", write: "setUint32" },
} as const;

function unsigned(writer: Writer, value: BinaryValue, width: number): number {
  if (!Predicate.isNumber(value) || !Number.isInteger(value) || value < 0 || value >= 2 ** width) {
    return writer.fail(`Expected an unsigned ${width}-bit integer`, value);
  }

  return value;
}

function integer(width: 1 | 2 | 4 | 8 | 16): Field {
  if (width === 16) {
    const max = (1n << 128n) - 1n;

    return {
      read(reader) {
        const start = reader.takeBytes(16);
        let value = 0n;

        for (let i = 0; i < 16; i++) {
          value = (value << 8n) | BigInt(reader.bytes[start + i]);
        }

        return value;
      },
      write(writer, value) {
        if (!Predicate.isBigInt(value) || value < 0n || value > max) {
          return writer.fail("Expected an unsigned 128-bit bigint", value);
        }

        const start = writer.takeBytes(16);

        for (let i = 15; i >= 0; i--) {
          writer.bytes[start + i] = Number(value & 0xffn);
          value >>= 8n;
        }
      },
    };
  }

  if (width === 8) {
    return {
      read: (reader) => reader.view.getBigUint64(reader.takeBytes(8)),
      write(writer, value) {
        if (!Predicate.isBigInt(value) || value < 0n || value > 0xffff_ffff_ffff_ffffn) {
          return writer.fail("Expected an unsigned 64-bit bigint", value);
        }

        const offset = writer.takeBytes(8);
        writer.view.setBigUint64(offset, value);
      },
    };
  }

  const { read, write } = numberAccess[width];

  return {
    read: (reader) => reader.view[read](reader.takeBytes(width)),
    write(writer, value) {
      const n = unsigned(writer, value, width * 8);
      const offset = writer.takeBytes(width);

      writer.view[write](offset, n);
    },
  };
}

function bits(width: number): Field {
  checkBitWidth(width);

  return {
    read(reader) {
      const start = reader.takeBits(width);
      let value = 0;

      for (let bit = start; bit < start + width; bit++) {
        value = value * 2 + ((reader.bytes[Math.floor(bit / 8)] >>> (7 - (bit % 8))) & 1);
      }

      return value;
    },
    write(writer, value) {
      const n = unsigned(writer, value, width);
      const start = writer.takeBits(width);

      for (let i = 0; i < width; i++) {
        const bit = start + i;
        writer.bytes[Math.floor(bit / 8)] |= ((n >>> (width - 1 - i)) & 1) << (7 - (bit % 8));
      }
    },
  };
}

// A binding's position in the enclosing field list is its slot in Cursor.lengths.
// Nested structs extend that list; array elements reuse the same slots on every iteration.
interface Binding {
  readonly key: string;
  readonly info: BinaryInfo;
}

type Length = (cursor: Cursor) => number;

function compileLength(spec: LengthSpec, scope: ReadonlyArray<Binding>): Length {
  const length = parseLength(spec);

  if (Predicate.isNumber(length)) return () => length;

  const slot = scope.findLastIndex(({ key }) => key === length);
  const info = scope[slot]?.info;

  if (
    !(Predicate.isTagged(info, "Bits") || (Predicate.isTagged(info, "Integer") && info.width < 8))
  ) {
    throw new TypeError(`Length reference '${length}' requires a preceding unsigned number field`);
  }

  return (cursor) => cursor.lengths[slot];
}

function bytes(length: Length): Field {
  return {
    read(reader) {
      const size = length(reader);
      const start = reader.takeBytes(size);

      return new Uint8Array(reader.bytes.subarray(start, start + size));
    },
    write(writer, value) {
      const size = length(writer);

      if (!Predicate.isUint8Array(value) || value.length !== size) {
        return writer.fail(`Expected exactly ${size} bytes`, value);
      }

      const start = writer.takeBytes(size);
      writer.bytes.set(value, start);
    },
  };
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;

  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return false;
  }

  return true;
}

function formatBytes(bytes: Uint8Array): string {
  let out = "";

  for (let i = 0; i < bytes.length; i++) {
    if (i > 0) out += " ";
    out += bytes[i].toString(16).padStart(2, "0");
  }

  return out;
}

function literal(expected: Uint8Array): Field {
  const value = expected.slice();

  return {
    read(reader) {
      const start = reader.takeBytes(value.length);
      const actual = reader.bytes.subarray(start, start + value.length);

      if (!sameBytes(actual, value)) {
        return reader.fail(`Expected literal ${formatBytes(value)}`, actual);
      }

      return value.slice();
    },
    write(writer, input) {
      if (!Predicate.isUint8Array(input) || !sameBytes(input, value)) {
        return writer.fail(`Expected literal ${formatBytes(value)}`, input);
      }

      const start = writer.takeBytes(value.length);
      writer.bytes.set(value, start);
    },
  };
}

// A SchemaBinary frame is a uvarint length followed by that many bytes, so the
// header alone says where the frame ends. `SchemaBinary.parser` reads frames
// the same way.
function frameHeader(reader: Reader) {
  if (reader.position % 8 !== 0) reader.fail("Expected a byte boundary");

  const start = reader.position / 8;
  let length = 0;

  for (let i = 0; i < 10; i++) {
    reader.ensure(start + i + 1);
    const byte = reader.bytes[start + i];
    length += (byte & 0x7f) * 128 ** i;

    if ((byte & 0x80) !== 0) continue;

    if (length === 0) reader.fail("Expected a nonzero frame length");

    if (!Number.isSafeInteger(length)) reader.fail("Expected a frame length within 2^53 - 1");

    return { header: i + 1, length };
  }

  return reader.fail("Expected a uvarint frame length");
}

function schemaField(): Field {
  return {
    read(reader) {
      const { header, length } = frameHeader(reader);
      const offset = reader.takeBytes(header + length);

      return new Uint8Array(reader.bytes.subarray(offset, offset + header + length));
    },
    write(writer, value) {
      if (!Predicate.isUint8Array(value)) {
        return writer.fail("Expected a SchemaBinary frame", value);
      }

      const start = writer.takeBytes(value.length);
      writer.bytes.set(value, start);
    },
  };
}

function array(element: Field, length: Length): Field {
  return {
    read(reader) {
      const size = length(reader);
      const result: Array<BinaryValue> = [];

      for (let i = 0; i < size; i++) {
        reader.path.push(i);
        result.push(element.read(reader));
        reader.path.pop();
      }

      return result;
    },
    write(writer, value) {
      const size = length(writer);

      if (!Arr.isArray<BinaryValue>(value) || value.length !== size) {
        return writer.fail(`Expected exactly ${size} array elements`, value);
      }

      for (let i = 0; i < size; i++) {
        writer.path.push(i);
        element.write(writer, value[i]);
        writer.path.pop();
      }
    },
  };
}

function struct(
  layouts: Readonly<Record<string, BinaryInfo>>,
  scope: ReadonlyArray<Binding>,
): Field {
  const bindings = scope.slice();

  const fields = Object.entries(layouts).map(([key, info]) => {
    const field = compile(info, bindings);
    const slot = bindings.length;
    bindings.push({ key, info });

    return { key, slot, field };
  });

  return {
    read(reader) {
      const record: Record<string, BinaryValue> = {};

      for (const { key, slot, field } of fields) {
        reader.path.push(key);
        const value = field.read(reader);
        Records.assignProperty(record, key, value);

        if (Predicate.isNumber(value)) reader.lengths[slot] = value;
        reader.path.pop();
      }

      return record;
    },
    write(writer, record) {
      if (!Predicate.isObject(record) || Predicate.isUint8Array(record)) {
        return writer.fail("Expected a struct", record);
      }

      for (const { key, slot, field } of fields) {
        writer.path.push(key);

        if (!Object.hasOwn(record, key)) writer.fail(`Missing struct field '${key}'`);
        const value = record[key];
        field.write(writer, value);

        if (Predicate.isNumber(value)) writer.lengths[slot] = value;
        writer.path.pop();
      }
    },
  };
}

function compile(info: BinaryInfo, scope: ReadonlyArray<Binding>): Field {
  return Match.value(info).pipe(
    Match.tagsExhaustive({
      Integer: (info) => integer(info.width),
      Bits: (info) => bits(info.width),
      Bytes: (info) => bytes(compileLength(info.length, scope)),
      Literal: (info) => literal(info.bytes),
      Array: (info) => array(compile(info.element, scope), compileLength(info.length, scope)),
      Struct: (info) => struct(info.fields, scope),
      Schema: () => schemaField(),
    }),
  );
}

function wireGetter<A, B>(
  run: (input: A, options: SchemaAST.ParseOptions) => B,
): SchemaGetter.Getter<B, A> {
  return SchemaGetter.transformEffect((input, options) => {
    try {
      return Effect.succeed(run(input, options));
    } catch (cause) {
      return SchemaIssue.isIssue(cause) ? Effect.fail(cause) : Effect.die(cause);
    }
  });
}

export const wire = Function.memoize((info: BinaryInfo) => {
  const field = compile(info, []);

  return {
    decode: wireGetter((bytes: Uint8Array, options) => field.read(new Reader(bytes, options))),
    encode: wireGetter((value: BinaryValue, options) => {
      const writer = new Writer(options);
      field.write(writer, value);

      return writer.finish();
    }),
  };
});

export function frameLength(
  bytes: Uint8Array,
  offset: number,
  schema: Schema.Schema<number>,
): number | undefined {
  const info = getBinaryInfo(schema);

  if (
    info?._tag !== "Integer" ||
    (info.width !== 1 && info.width !== 2 && info.width !== 4) ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset + info.width > bytes.length
  ) {
    return undefined;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  return view[numberAccess[info.width].read](offset);
}
