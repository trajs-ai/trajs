import { Schema } from "effect";

import { Capability } from "#/build/Capability.ts";
import { Mount } from "#/build/Mount.ts";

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
    exclude: Schema.optional(Schema.NonEmptyArray(Schema.String)),
    parents: Schema.optional(Schema.Boolean),
  },
  Env: { env: Schema.Record(Schema.String, Schema.String) },
  Workdir: { path: Schema.String },
  User: { user: Schema.String },
  Add: {
    src: Schema.NonEmptyArray(Schema.String),
    dest: Schema.String,
    chown: Schema.optional(Schema.String),
    chmod: Schema.optional(Schema.String),
    link: Schema.optional(Schema.Boolean),
    exclude: Schema.optional(Schema.NonEmptyArray(Schema.String)),
    keepGitDir: Schema.optional(Schema.Boolean),
    checksum: Schema.optional(Schema.String),
  },
  Arg: {
    name: Schema.String,
    default: Schema.optional(Schema.String),
    global: Schema.optional(Schema.Boolean),
  },
  Expose: {
    port: Schema.Int,
    protocol: Schema.optional(Schema.Literals(["tcp", "udp", "sctp"])),
  },
  Healthcheck: {
    cmd: Schema.NonEmptyArray(Schema.String),
    interval: Schema.optional(Schema.String),
    timeout: Schema.optional(Schema.String),
    startPeriod: Schema.optional(Schema.String),
    retries: Schema.optional(Schema.Int),
  },
  HealthcheckNone: {},
  Label: { labels: Schema.Record(Schema.String, Schema.String) },
  Shell: { shell: Schema.NonEmptyArray(Schema.String) },
  Stopsignal: { signal: Schema.String },
  Volume: { paths: Schema.NonEmptyArray(Schema.String) },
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
    Copy: ({ from, chown, chmod, link, exclude, parents }) => [
      ...(from === undefined ? [] : requirement("copy.from")),
      ...(chown === undefined ? [] : requirement("copy.chown")),
      ...(chmod === undefined ? [] : requirement("copy.chmod")),
      ...(link === true ? requirement("copy.link") : []),
      ...(exclude === undefined ? [] : requirement("copy.exclude")),
      ...(parents === true ? requirement("copy.parents") : []),
    ],
    Env: () => requirement("env.persist"),
    Workdir: () => [],
    User: () => [],
    Add: () => requirement("add"),
    Arg: () => requirement("arg"),
    Expose: () => requirement("expose"),
    Healthcheck: () => requirement("healthcheck"),
    HealthcheckNone: () => requirement("healthcheck"),
    Label: () => requirement("label"),
    Shell: () => requirement("shell"),
    Stopsignal: () => requirement("stopsignal"),
    Volume: () => requirement("volume"),
  });
