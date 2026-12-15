import { Schema } from "effect";

export const Capability = Schema.Literals([
  "build.stage.multiple",
  "copy.chmod",
  "copy.chown",
  "copy.from",
  "copy.link",
  "env.persist",
  "run.mount.cache",
  "run.mount.tmpfs",
  "run.network.host",
  "run.network.none",
]);

export type Capability = typeof Capability.Type;
