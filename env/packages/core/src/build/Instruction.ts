import { Array, Schema, Struct } from "effect";

import type { Capability } from "#/build/Containerfile.ts";
import { Mount } from "#/build/Mount.ts";

const copyOptions = {
  chown: Schema.optional(Schema.String),
  chmod: Schema.optional(Schema.String),
  link: Schema.optional(Schema.Boolean),
  exclude: Schema.optional(Schema.NonEmptyArray(Schema.String)),
};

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
    ...copyOptions,
    parents: Schema.optional(Schema.Boolean),
  },
  Env: { env: Schema.Record(Schema.String, Schema.String) },
  Workdir: { path: Schema.String },
  User: { user: Schema.String },
  Add: {
    src: Schema.NonEmptyArray(Schema.String),
    dest: Schema.String,
    ...copyOptions,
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

declare const Requirements: unique symbol;

type Command<
  Tag extends keyof typeof Instruction.cases,
  C extends Capability = never,
> = (typeof Instruction.cases)[Tag]["Type"] & { readonly [Requirements]?: () => C };

export type Instruction<C extends Capability = Capability> = Command<
  keyof typeof Instruction.cases,
  C
>;

const mountCapabilities = {
  Cache: "run.mount.cache",
  Tmpfs: "run.mount.tmpfs",
} satisfies Record<Mount["_tag"], Capability>;

type RunNeeds<O> =
  | (O extends { readonly mounts: ReadonlyArray<infer M extends Mount> }
      ? (typeof mountCapabilities)[M["_tag"]]
      : never)
  | (O extends { readonly network: "none" }
      ? "run.network.none"
      : O extends { readonly network: "host" }
        ? "run.network.host"
        : never);

type CopyNeeds<O> =
  | (O extends { readonly from: string } ? "copy.from" : never)
  | (O extends { readonly chown: string } ? "copy.chown" : never)
  | (O extends { readonly chmod: string } ? "copy.chmod" : never)
  | (O extends { readonly link: true } ? "copy.link" : never)
  | (O extends { readonly exclude: ReadonlyArray<string> } ? "copy.exclude" : never)
  | (O extends { readonly parents: true } ? "copy.parents" : never);

export const stage = (
  image: string,
  options?: { readonly name?: string | undefined },
): Command<"Stage", "build.stage.multiple"> =>
  Instruction.cases.Stage.make({ image, name: options?.name });

export const run = <const O extends Omit<typeof Instruction.cases.Run.Type, "_tag" | "cmd"> = {}>(
  cmd: string,
  options?: O,
): Command<"Run", RunNeeds<O>> => Instruction.cases.Run.make({ ...options, cmd });

export const copy = <
  const O extends Omit<typeof Instruction.cases.Copy.Type, "_tag" | "src" | "dest"> = {},
>(
  src: Array.NonEmptyReadonlyArray<string>,
  dest: string,
  options?: O,
): Command<"Copy", CopyNeeds<O>> => Instruction.cases.Copy.make({ ...options, src, dest });

export const env = (env: Record<string, string>): Command<"Env", "env.persist"> =>
  Instruction.cases.Env.make({ env });

export const workdir = (path: string): Command<"Workdir"> =>
  Instruction.cases.Workdir.make({ path });

export const user = (user: string): Command<"User"> => Instruction.cases.User.make({ user });

export const add = (
  src: Array.NonEmptyReadonlyArray<string>,
  dest: string,
  options?: Omit<typeof Instruction.cases.Add.Type, "_tag" | "src" | "dest">,
): Command<"Add", "add"> => Instruction.cases.Add.make({ ...options, src, dest });

export const arg = (
  name: string,
  options?: Omit<typeof Instruction.cases.Arg.Type, "_tag" | "name">,
): Command<"Arg", "arg"> => Instruction.cases.Arg.make({ ...options, name });

export const expose = (
  port: number,
  options?: Pick<typeof Instruction.cases.Expose.Type, "protocol">,
): Command<"Expose", "expose"> => Instruction.cases.Expose.make({ ...options, port });

export const healthcheck = (
  cmd: Array.NonEmptyReadonlyArray<string>,
  options?: Omit<typeof Instruction.cases.Healthcheck.Type, "_tag" | "cmd">,
): Command<"Healthcheck", "healthcheck"> => Instruction.cases.Healthcheck.make({ ...options, cmd });

export const disableHealthcheck = (): Command<"HealthcheckNone", "healthcheck"> =>
  Instruction.cases.HealthcheckNone.make({});

export const label = (labels: Record<string, string>): Command<"Label", "label"> =>
  Instruction.cases.Label.make({ labels });

export const shell = (shell: Array.NonEmptyReadonlyArray<string>): Command<"Shell", "shell"> =>
  Instruction.cases.Shell.make({ shell });

export const stopsignal = (signal: string): Command<"Stopsignal", "stopsignal"> =>
  Instruction.cases.Stopsignal.make({ signal });

export const volume = (
  ...paths: Array.NonEmptyReadonlyArray<string>
): Command<"Volume", "volume"> => Instruction.cases.Volume.make({ paths });

const quoted = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`;

export const aptInstall = (...packages: Array.NonEmptyReadonlyArray<string>) =>
  run(
    `apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ${packages.map(quoted).join(" ")} && rm -rf /var/lib/apt/lists/*`,
  );

export const installBun = (
  options: { readonly from?: string | undefined; readonly dest?: string | undefined } = {},
) =>
  copy(["/usr/local/bin/bun"], options.dest ?? "/usr/local/bin/bun", {
    from: options.from ?? "oven/bun:1",
  });

export const gitClone = (
  url: string,
  options: {
    readonly branch?: string | undefined;
    readonly depth?: number | undefined;
    readonly dest?: string | undefined;
  } = {},
) =>
  run(
    [
      "git clone",
      options.depth === undefined ? undefined : `--depth=${options.depth}`,
      options.branch === undefined ? undefined : `--branch=${quoted(options.branch)}`,
      quoted(url),
      options.dest === undefined ? undefined : quoted(options.dest),
    ]
      .filter((part) => part !== undefined)
      .join(" "),
  );

export const available = (...programs: Array.NonEmptyReadonlyArray<string>) =>
  run(programs.map((program) => `command -v ${quoted(program)}`).join(" && "));

const copyFields = ["from", ...Struct.keys(copyOptions), "parents"] as const;

const requirement = (capability: Capability) => () => [capability];

export const requirements: (instruction: Instruction) => ReadonlyArray<Capability> =
  Instruction.match({
    Stage: requirement("build.stage.multiple"),
    Run: ({ mounts, network }) => {
      const required: Array<Capability> =
        mounts?.map((mount) => mountCapabilities[mount._tag]) ?? [];

      if (network !== undefined) required.push(`run.network.${network}`);

      return required;
    },
    Copy: (copy) => {
      const required = Array.empty<Capability>();

      for (const key of copyFields) {
        const value = copy[key];

        if (value !== undefined && value !== false) required.push(`copy.${key}`);
      }

      return required;
    },
    Env: requirement("env.persist"),
    Workdir: () => [],
    User: () => [],
    Add: requirement("add"),
    Arg: requirement("arg"),
    Expose: requirement("expose"),
    Healthcheck: requirement("healthcheck"),
    HealthcheckNone: requirement("healthcheck"),
    Label: requirement("label"),
    Shell: requirement("shell"),
    Stopsignal: requirement("stopsignal"),
    Volume: requirement("volume"),
  });

const given = (key: string, value: string | number | undefined): ReadonlyArray<string> =>
  value === undefined ? [] : [`${key}=${value}`];

const mountFlag = Mount.match({
  Cache: ({ target, id, sharing }) =>
    [
      "--mount=type=cache",
      `target=${target}`,
      ...given("id", id),
      ...given("sharing", sharing),
    ].join(","),
  Tmpfs: ({ target, size }) =>
    ["--mount=type=tmpfs", `target=${target}`, ...given("size", size)].join(","),
});

const assignments = (record: Record<string, string>): string =>
  Object.keys(record)
    .sort()
    .map((key) => `${key}=${JSON.stringify(record[key])}`)
    .join(" ");

const copyFlags = (
  instruction: typeof Instruction.cases.Copy.Type | typeof Instruction.cases.Add.Type,
) => [
  ...given("--chown", instruction.chown),
  ...given("--chmod", instruction.chmod),
  ...(instruction.link ? ["--link"] : []),
  ...(instruction.exclude ?? []).map((pattern) => `--exclude=${pattern}`),
];

export const render: (instruction: Instruction) => string = Instruction.match({
  Stage: ({ image, name }) => (name === undefined ? `FROM ${image}` : `FROM ${image} AS ${name}`),
  Run: ({ cmd, mounts, network }) =>
    ["RUN", ...(mounts ?? []).map(mountFlag), ...given("--network", network), cmd].join(" "),
  Copy: (copy) =>
    [
      "COPY",
      ...given("--from", copy.from),
      ...copyFlags(copy),
      ...(copy.parents ? ["--parents"] : []),
      JSON.stringify([...copy.src, copy.dest]),
    ].join(" "),
  Add: (add) =>
    [
      "ADD",
      ...copyFlags(add),
      ...(add.keepGitDir ? ["--keep-git-dir=true"] : []),
      ...given("--checksum", add.checksum),
      JSON.stringify([...add.src, add.dest]),
    ].join(" "),
  Env: ({ env }) => `ENV ${assignments(env)}`,
  Workdir: ({ path }) => `WORKDIR ${path}`,
  User: ({ user }) => `USER ${user}`,
  Arg: ({ name, default: value }) => (value === undefined ? `ARG ${name}` : `ARG ${name}=${value}`),
  Expose: ({ port, protocol }) => `EXPOSE ${port}${protocol === undefined ? "" : `/${protocol}`}`,
  Healthcheck: ({ cmd, interval, timeout, startPeriod, retries }) =>
    [
      "HEALTHCHECK",
      ...given("--interval", interval),
      ...given("--timeout", timeout),
      ...given("--start-period", startPeriod),
      ...given("--retries", retries),
      "CMD",
      JSON.stringify(cmd),
    ].join(" "),
  HealthcheckNone: () => "HEALTHCHECK NONE",
  Label: ({ labels }) => `LABEL ${assignments(labels)}`,
  Shell: ({ shell }) => `SHELL ${JSON.stringify(shell)}`,
  Stopsignal: ({ signal }) => `STOPSIGNAL ${signal}`,
  Volume: ({ paths }) => `VOLUME ${JSON.stringify(paths)}`,
});
