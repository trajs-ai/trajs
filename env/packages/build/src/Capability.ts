import { Schema } from "effect";

export const Capability = Schema.Literals([
  "copy.chmod",
  "copy.chown",
  "copy.link",
  "env.persist",
  "run.mount.cache",
  "run.mount.tmpfs",
  "run.network.host",
  "run.network.none",
]);

export type Capability = typeof Capability.Type;
