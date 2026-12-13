import { Schema } from "effect";

import { Capability } from "#/Capability.ts";
import { Mount } from "#/Mount.ts";

// Every fact about how an environment is built. A parameter only some backends
// can execute stays in the language: the instruction demands the capability
// instead of the language hiding the parameter.
export const Instruction = Schema.TaggedUnion({
  Run: {
    cmd: Schema.String,
    mounts: Schema.optional(Schema.NonEmptyArray(Mount)),
    network: Schema.optional(Schema.Literals(["none", "host"])),
  },
  Copy: {
    src: Schema.NonEmptyArray(Schema.String),
    dest: Schema.String,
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

// Naming a parameter is what asks for its capability, so requirements are read
// from the instruction instead of declared beside it: the two cannot drift.
// `Env` asks unconditionally: the statement sets a variable of the image, and a
// backend that only sets build-scoped variables cannot express it.
export const requirements = (instruction: Instruction): ReadonlyArray<Capability> =>
  Instruction.match(instruction, {
    Run: ({ mounts, network }) => [
      ...(mounts ?? []).flatMap(mountRequirements),
      ...(network === undefined ? [] : networkRequirements(network)),
    ],
    Copy: ({ chown, chmod, link }) => [
      ...(chown === undefined ? [] : requirement("copy.chown")),
      ...(chmod === undefined ? [] : requirement("copy.chmod")),
      ...(link === true ? requirement("copy.link") : []),
    ],
    Env: () => requirement("env.persist"),
    Workdir: () => [],
    User: () => [],
  });
