import { describe, expect, test } from "vite-plus/test";

import { seekSequence } from "#/internal/seek-sequence.ts";

describe("seekSequence", () => {
  test("exact match finds sequence", () => {
    expect(seekSequence(["foo", "bar", "baz"], ["bar", "baz"], 0, false)).toBe(1);
  });

  test("rstrip match ignores trailing whitespace", () => {
    expect(seekSequence(["foo   ", "bar\t\t"], ["foo", "bar"], 0, false)).toBe(0);
  });

  test("trim match ignores leading and trailing whitespace", () => {
    expect(seekSequence(["    foo   ", "   bar\t"], ["foo", "bar"], 0, false)).toBe(0);
  });

  test("pattern longer than input returns none", () => {
    expect(seekSequence(["just one line"], ["too", "many", "lines"], 0, false)).toBeUndefined();
  });
});
