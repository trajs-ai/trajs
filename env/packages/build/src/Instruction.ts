import { Schema } from "effect";

import { Capability } from "#/Capability.ts";
import { Mount } from "#/Mount.ts";

export const Instruction = Schema.TaggedUnion({
  Run: {
    cmd: Schema.String,
    mounts: Schema.optional(Schema.NonEmptyArray(Mount)),
    network: Schema.optional(Schema.Literals(["none", "host"])),
  },
  Stage: {
    image: Schema.String,
    name: Schema.optional(Schema.String),
  },
  Copy: {
    src: Schema.NonEmptyArray(Schema.String),
    dest: Schema.String,
    from: Schema.optional(Schema.String),
    chown: Schema.optional(Schema.String),
    chmod: Schema.optional(Schema.String),
    link: Schema.optional(Schema.Boolean),
  },
  Env: { env: Schema.Record(Schema.String, Schema.String) },
  Workdir: { path: Schema.String },
  User: { user: Schema.String },
});

export type Instruction = typeof Instruction.Type;

const requirement = (capability: Capability): ReadonlyArray<Capability> => [capability];

const mountRequirements = (mount: Mount): ReadonlyArray<Capability> =>
  Mount.match(mount, {
    Cache: () => requirement("run.mount.cache"),
    Tmpfs: () => requirement("run.mount.tmpfs"),
  });

const networkRequirements = (network: "none" | "host"): ReadonlyArray<Capability> =>
  requirement(network === "none" ? "run.network.none" : "run.network.host");

export const requirements = (instruction: Instruction): ReadonlyArray<Capability> =>
  Instruction.match(instruction, {
    Stage: () => requirement("build.stage.multiple"),
    Run: ({ mounts, network }) => [
      ...(mounts ?? []).flatMap(mountRequirements),
      ...(network === undefined ? [] : networkRequirements(network)),
    ],
    Copy: ({ from, chown, chmod, link }) => [
      ...(from === undefined ? [] : requirement("copy.from")),
      ...(chown === undefined ? [] : requirement("copy.chown")),
      ...(chmod === undefined ? [] : requirement("copy.chmod")),
      ...(link === true ? requirement("copy.link") : []),
    ],
    Env: () => requirement("env.persist"),
    Workdir: () => [],
    User: () => [],
  });
