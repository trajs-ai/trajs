import { Resources } from "@trajs/env-build";
import { Schema } from "effect";

export const RuntimeCapability = Schema.Literals([
  "environment",
  ...Resources.Capability.literals,
  "start.ready",
]);

export type RuntimeCapability = typeof RuntimeCapability.Type;
