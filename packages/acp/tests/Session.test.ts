import { describe, expect, it } from "vite-plus/test";

import * as Session from "#/Session.ts";

describe("Session", () => {
  it("carries the protocol version in every payload", () => {
    const event = Session.Notice.make({
      data: {
        version: "2",
        severity: "info",
        title: "hello",
      },
    });

    expect(event._tag).toBe("@trajs/acp/notice");
    expect(event.data.version).toBe("2");
  });

  it("rejects a payload from another protocol version", () => {
    expect(() =>
      Session.Notice.make({
        data: {
          // @ts-expect-error version is the protocol version literal
          version: "1",
          severity: "info",
          title: "hello",
        },
      }),
    ).toThrow();
  });

  it("registers only the session events", () => {
    const tags = Session.kit.exts
      .map((extension) => extension.tag)
      .filter((tag) => tag.startsWith("@trajs/acp/"));

    expect(tags).toHaveLength(12);
    expect(tags).toContain("@trajs/acp/user_message");
    expect(tags).toContain("@trajs/acp/session_message");
    expect(tags).toContain("@trajs/acp/state_update");
    expect(tags).not.toContain("@trajs/acp/tool_call_update");
  });
});
