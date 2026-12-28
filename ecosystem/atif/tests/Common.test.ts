import { Schema } from "effect";
import { describe, expect, it } from "vite-plus/test";

import * as Common from "#/Common.ts";

const _version = "ATIF-v2.0";

const decodeUnknown = Schema.decodeUnknownSync;

describe("Common", () => {
  it("stamps the protocol version on construction", () => {
    const principal = Common.Principal.make({ identifier: "ada" });

    expect(principal._version).toBe(_version);
  });

  it("rejects a payload from another protocol version", () => {
    expect(() =>
      Schema.decodeSync(Common.ErrorInfo)({
        // @ts-expect-error _version is the protocol version literal
        _version: "ATIF-v1.8",
        message: "boom",
      }),
    ).toThrow();
  });

  it("accepts any RFC 3339 offset and normalizes to UTC", () => {
    const decoded = Schema.decodeSync(Common.Timestamp)("2026-10-30T18:00:00+08:00");

    expect(Schema.encodeSync(Common.Timestamp)(decoded)).toBe("2026-10-30T10:00:00.000Z");
  });

  it("requires a lowercase 64-hex sha256 digest", () => {
    const digest = `urn:sha256:${"a".repeat(64)}`;

    expect(Schema.decodeSync(Common.Sha256Urn)(digest)).toBe(digest);
    expect(() => Schema.decodeSync(Common.Sha256Urn)(digest.toUpperCase())).toThrow();
  });

  it("requires a digest or uri on every blob reference", () => {
    const base = { _version, media_type: "text/plain" } as const;

    expect(Schema.decodeSync(Common.BlobReference)({ ...base, uri: "blobs/a" })).toEqual({
      ...base,
      uri: "blobs/a",
    });
    expect(() => Schema.decodeSync(Common.BlobReference)(base)).toThrow();
  });

  it("selects a content part by its payload", () => {
    expect(Schema.decodeSync(Common.ContentPart)({ _version, type: "text", text: "hi" })).toEqual({
      _version,
      type: "text",
      text: "hi",
    });
    expect(
      Schema.decodeSync(Common.ContentPart)({ _version, type: "action", action_id: "c1" }),
    ).toEqual({
      _version,
      type: "action",
      action_id: "c1",
    });
    expect(() => decodeUnknown(Common.ContentPart)({ _version, type: "text" })).toThrow();
    expect(() => decodeUnknown(Common.ContentPart)({ _version, type: "image" })).toThrow();
  });

  it("excludes action parts from action output", () => {
    expect(() =>
      decodeUnknown(Common.OutputContentPart)({ _version, type: "action", action_id: "c1" }),
    ).toThrow();
  });

  it("keeps token counts inclusive of cached and reasoning tokens", () => {
    const metrics = decodeUnknown(Common.StepMetrics);

    expect(metrics({ _version, input_tokens: 10, cache_read_tokens: 4 })).toEqual({
      _version,
      input_tokens: 10,
      cache_read_tokens: 4,
    });
    expect(() => metrics({ _version, input_tokens: 2, cache_read_tokens: 4 })).toThrow();
    expect(() => metrics({ _version, cache_read_tokens: 4 })).toThrow();
    expect(() => metrics({ _version, reasoning_tokens: 1 })).toThrow();
  });

  it("rejects an empty field modification", () => {
    const input: unknown = { _version };

    expect(() => decodeUnknown(Common.FieldModification)(input)).toThrow();
    const emptyRedactions: unknown = { _version, redactions: [] };

    expect(() => decodeUnknown(Common.FieldModification)(emptyRedactions)).toThrow();
  });

  it("rejects a closed vocabulary outside its values", () => {
    expect(() => decodeUnknown(Common.ActionExecutor)({ _version, executor: "sandbox" })).toThrow();
    expect(() =>
      decodeUnknown(Common.ApprovalInfo)({
        _version,
        decision: "approved",
        authority: "operator",
      }),
    ).toThrow();
  });
});
