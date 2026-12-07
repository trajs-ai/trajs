import { Schema } from "effect";
import { SchemaBinary } from "effect/encoding";
import { describe, expect, it } from "vite-plus/test";

import * as Exchange from "#/Exchange.ts";

const uuidBytes = (seed: number) =>
  Uint8Array.from({ length: 16 }, (_, index) => (seed + index) % 256);

const chain = Uint8Array.from({ length: 8 }, (_, index) => index);

const eventMeta: Exchange.PartMeta = {
  _tag: "Event",
  uuid: uuidBytes(1),
  sessionId: "session-1",
  timestamp: 1_700_000_000_000,
  startTimestamp: undefined,
};

const metricMeta: Exchange.PartMeta = {
  _tag: "Metric",
  uuid: uuidBytes(2),
  timestamp: 1_700_000_000_001,
  startTimestamp: 1_700_000_000_000,
};

const responseMeta: Exchange.PartMeta = {
  _tag: "Response",
  uuid: uuidBytes(3),
  sessionId: undefined,
  timestamp: 1_700_000_000_002,
  startTimestamp: undefined,
};

const sessionMeta: Exchange.PartMeta = {
  _tag: "Session",
  uuid: uuidBytes(4),
  session: { _tag: "main", id: "main" },
};

const footer: Exchange.Footer = {
  crc: 0xdeadbeef,
  chain,
  chunkCount: 2,
  chunks: [
    { len: 32, count: 2 },
    { len: 64, count: 1 },
  ],
  metas: [eventMeta, metricMeta, responseMeta, sessionMeta],
};

describe("Footer", () => {
  it("round-trips every part meta", () => {
    const bytes = Schema.encodeSync(Exchange.FooterCodec)(footer);

    // Strict equality keeps the optional keys of a meta present as `undefined`.
    expect(Schema.decodeSync(Exchange.FooterCodec)(bytes)).toStrictEqual(footer);
  });

  it("round-trips an empty metas array", () => {
    const empty: Exchange.Footer = { ...footer, chunkCount: 0, chunks: [], metas: [] };

    const bytes = Schema.encodeSync(Exchange.FooterCodec)(empty);

    expect(Schema.decodeSync(Exchange.FooterCodec)(bytes)).toStrictEqual(empty);
  });

  it("embeds the metas as one SchemaBinary frame", () => {
    const frame = Schema.encodeSync(SchemaBinary.toCodec(Schema.Array(Exchange.PartMeta)))(
      footer.metas,
    );

    const bytes = Schema.encodeSync(Exchange.FooterCodec)(footer);

    expect(Array.from(bytes.subarray(bytes.length - frame.length))).toEqual(Array.from(frame));
  });

  it("rejects a truncated metas frame", () => {
    const bytes = Schema.encodeSync(Exchange.FooterCodec)(footer);

    expect(() =>
      Schema.decodeSync(Exchange.FooterCodec)(bytes.subarray(0, bytes.length - 1)),
    ).toThrow();
  });
});
