import { Schema } from "effect";

export const RuntimeCapability = Schema.Literals([
  "environment",
  "resources.cpuCount",
  "resources.memoryMB",
  "start.ready",
]);

export type RuntimeCapability = typeof RuntimeCapability.Type;
