import { Schema } from "effect";
import { describe, expect, it } from "vite-plus/test";

import * as Reward from "#/http/Reward.ts";

describe("Reward", () => {
  it("reports a scalar reward under the reward event type", () => {
    const body = Reward.EventCreate.make({ data: { value: 1 } });

    expect(body).toEqual({ event_type: "reward", data: { value: 1 } });
  });

  it("rejects a non-finite reward value", () => {
    expect(() => Reward.EventCreate.make({ data: { value: Number.NaN } })).toThrow();
  });

  it("decodes the event the gateway echoes back", () => {
    const event = Schema.decodeSync(Reward.Event)({
      event_type: "reward",
      rollout_id: "r1",
      attempt_id: "0",
      timestamp: 1755600000.5,
      data: { value: 0.5, source: "agent", reason: "tests passed" },
    });

    expect(event.data.reason).toBe("tests passed");
  });
});
