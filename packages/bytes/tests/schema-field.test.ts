import { Context, Effect, Schema, SchemaTransformation } from "effect";
import { SchemaBinary } from "effect/encoding";
import { describe, expect, it } from "vite-plus/test";

import * as BinaryLayout from "#/BinaryLayout.ts";

const Meta = Schema.Struct({
  name: Schema.String,
  version: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
});

const meta = { name: "Ada", version: 2 };

type DecodingServices<S> = S extends { readonly DecodingServices: infer R } ? R : never;

type EncodingServices<S> = S extends { readonly EncodingServices: infer R } ? R : never;

describe("SchemaField", () => {
  it("embeds a SchemaBinary frame as is", () => {
    const codec = BinaryLayout.toCodec(
      BinaryLayout.Struct({ meta: BinaryLayout.SchemaField(Meta), id: BinaryLayout.Uint8 }),
    );

    const frame = Schema.encodeSync(SchemaBinary.toCodec(Meta))(meta);
    const bytes = Schema.encodeSync(codec)({ meta, id: 7 });
    const payload = bytes.subarray(0, frame.length);

    expect(bytes.length).toBe(frame.length + 1);
    expect(Array.from(payload)).toEqual(Array.from(frame));
    expect(bytes[frame.length]).toBe(7);
    expect(Schema.decodeSync(codec)(bytes)).toEqual({ meta, id: 7 });
  });

  it("embeds a frame whose length needs a multi-byte header", () => {
    const long = { name: "x".repeat(200), version: 2 };

    const codec = BinaryLayout.toCodec(
      BinaryLayout.Struct({ meta: BinaryLayout.SchemaField(Meta), id: BinaryLayout.Uint8 }),
    );

    const frame = Schema.encodeSync(SchemaBinary.toCodec(Meta))(long);
    const bytes = Schema.encodeSync(codec)({ meta: long, id: 9 });

    expect(frame.length).toBeGreaterThan(127);
    expect(bytes.length).toBe(frame.length + 1);
    expect(bytes[frame.length]).toBe(9);
    expect(Schema.decodeSync(codec)(bytes)).toEqual({ meta: long, id: 9 });
  });

  it("rejects a truncated frame", () => {
    const codec = BinaryLayout.toCodec(
      BinaryLayout.Struct({ meta: BinaryLayout.SchemaField(Meta) }),
    );

    const bytes = Schema.encodeSync(codec)({ meta });

    expect(() => Schema.decodeSync(codec)(bytes.subarray(0, bytes.length - 1))).toThrow();
  });

  it("embeds arrays of schemas", () => {
    const codec = BinaryLayout.toCodec(
      BinaryLayout.Struct({ items: BinaryLayout.Array(BinaryLayout.SchemaField(Meta), 2) }),
    );

    const value = { items: [meta, { name: "Bob", version: 3 }] };

    expect(Schema.decodeSync(codec)(Schema.encodeSync(codec)(value))).toEqual(value);
  });

  it("round-trips a schema with a transformation", () => {
    const codec = BinaryLayout.toCodec(
      BinaryLayout.Struct({ at: BinaryLayout.SchemaField(Schema.Date) }),
    );

    const at = new Date("2020-01-02T03:04:05.000Z");

    expect(Schema.decodeSync(codec)(Schema.encodeSync(codec)({ at }))).toEqual({ at });
  });

  it("reports schema failures from the embedded frame", () => {
    const codec = BinaryLayout.toCodec(
      BinaryLayout.Struct({ meta: BinaryLayout.SchemaField(Meta) }),
    );

    const bytes = Schema.encodeSync(codec)({ meta });
    bytes[bytes.length - 1] = 0xff;

    expect(() => Schema.decodeSync(codec)(bytes)).toThrow();
  });

  it("preserves decoding and encoding services", () => {
    class DecodePrefix extends Context.Service<DecodePrefix, string>()("test/DecodePrefix") {}

    class EncodeSuffix extends Context.Service<EncodeSuffix, string>()("test/EncodeSuffix") {}

    const Scoped = Schema.String.pipe(
      Schema.decodeTo(
        Schema.String,
        SchemaTransformation.transformEffect({
          decode: (value) => Effect.map(DecodePrefix, (prefix) => prefix + value),
          encode: (value) => Effect.map(EncodeSuffix, (suffix) => value + suffix),
        }),
      ),
    );

    const codec = BinaryLayout.toCodec(
      BinaryLayout.Struct({ value: BinaryLayout.SchemaField(Scoped) }),
    );

    // Compile-time: both requirements are carried by the struct codec.
    const assertType = <_T extends true>(): void => undefined;
    assertType<DecodePrefix extends DecodingServices<typeof codec> ? true : false>();
    assertType<EncodeSuffix extends EncodingServices<typeof codec> ? true : false>();

    const bytes = Effect.runSync(
      Effect.provideService(Schema.encodeEffect(codec)({ value: "x" }), EncodeSuffix, "!"),
    );

    expect(
      Effect.runSync(Effect.provideService(Schema.decodeEffect(codec)(bytes), DecodePrefix, "p-")),
    ).toEqual({ value: "p-x!" });
  });
});
