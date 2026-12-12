import { Schema } from "effect";

// What a backend has to provide before a template that names the matching
// parameter can run. One capability per parameter value, so a backend that
// supports `--network=none` need not support `--network=host`. A capability
// named after a statement instead (`env.persist`) is one that statement always
// asks for.
export const Capability = Schema.Literals([
  "copy.chmod",
  "copy.chown",
  "copy.link",
  "env.persist",
  "run.mount.cache",
  "run.mount.tmpfs",
  "run.network.host",
  "run.network.none",
  "start.ready",
]);

export type Capability = typeof Capability.Type;
