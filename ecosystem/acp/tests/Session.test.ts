import { describe, expect, it } from "vite-plus/test";

import * as Session from "#/Session.ts";

describe("Session", () => {
  it("carries the protocol version in every payload", () => {
    const event = Session.Notice.event.make({
      data: {
        _version: "2",
        severity: "info",
        title: "hello",
      },
    });

    expect(event._tag).toBe("@trajs/acp/notice");
    expect(event.data._version).toBe("2");
  });

  it("rejects a payload from another protocol version", () => {
    expect(() =>
      Session.Notice.event.make({
        data: {
          // @ts-expect-error _version is the protocol version literal
          _version: "1",
          severity: "info",
          title: "hello",
        },
      }),
    ).toThrow();
  });
});
