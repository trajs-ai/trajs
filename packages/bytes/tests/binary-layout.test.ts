import { Schema } from "effect";
import { describe, expect, it } from "vite-plus/test";

import * as BinaryLayout from "#/BinaryLayout.ts";

describe("Uint128", () => {
  const codec = BinaryLayout.toCodec(BinaryLayout.Uint128);
  const encode = Schema.encodeSync(codec);
  const decode = Schema.decodeSync(codec);

  it("encodes and decodes big-endian unsigned 128-bit integers", () => {
    const value = 0x0102_0304_0506_0708_090a_0b0c_0d0e_0f10n;

    expect(Array.from(encode(value))).toEqual([
      0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f,
      0x10,
    ]);
    expect(decode(encode(value))).toBe(value);
  });

  it("round-trips boundary values", () => {
    const values = [0n, 1n, 0xffff_ffff_ffff_ffffn, 1n << 64n, (1n << 128n) - 1n];

    for (const value of values) {
      expect(decode(encode(value))).toBe(value);
    }
  });

  it("rejects values that do not fit in 128 bits", () => {
    expect(() => encode(1n << 128n)).toThrow();
    expect(() => encode(-1n)).toThrow();
  });
});
