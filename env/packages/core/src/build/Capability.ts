import { Schema } from "effect";

import * as Network from "#/build/Network.ts";
import * as Resources from "#/build/Resources.ts";
import * as Snapshot from "#/build/Snapshot.ts";

export const Capability = Schema.Literals([
  "add",
  "arg",
  "build.stage.multiple",
  "copy.chmod",
  "copy.chown",
  "copy.exclude",
  "copy.from",
  "copy.link",
  "copy.parents",
  "env.persist",
  "expose",
  "healthcheck",
  "label",
  ...Network.Capability.literals,
  ...Resources.Capability.literals,
  "run.mount.cache",
  "run.mount.tmpfs",
  "run.network.host",
  "run.network.none",
  "shell",
  ...Snapshot.Capability.literals,
  "stopsignal",
  "volume",
]);

export type Capability = typeof Capability.Type;
