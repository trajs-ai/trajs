import { Schema } from "effect";

import * as Resources from "#/Resources.ts";

export const Capability = Schema.Literals([
  "add",
  "arg",
  "build.stage.multiple",
  "copy.chmod",
  "copy.chown",
  "copy.from",
  "copy.link",
  "env.persist",
  "expose",
  "healthcheck",
  "label",
  ...Resources.Capability.literals,
  "run.mount.cache",
  "run.mount.tmpfs",
  "run.network.host",
  "run.network.none",
  "shell",
  "stopsignal",
  "volume",
]);

export type Capability = typeof Capability.Type;
