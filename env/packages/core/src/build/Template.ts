import { Array, Predicate, Schema } from "effect";

import { Capability } from "#/build/Capability.ts";
import { Instruction, requirements as requirementsOf } from "#/build/Instruction.ts";
import { Mount } from "#/build/Mount.ts";
import { Snapshot } from "#/build/Snapshot.ts";

const idling: Array.NonEmptyReadonlyArray<string> = ["sleep", "infinity"];

declare const Requirements: unique symbol;

class TemplateClass extends Schema.Class<TemplateClass, { readonly brand: unique symbol }>(
  "Template",
)({
  image: Schema.String,
  name: Schema.optional(Schema.String),
  instructions: Schema.Array(Instruction),
  start: Snapshot.fields.start,
}) {
  pipe<C extends Capability>(this: Template<C>): Template<C>;

  pipe<C extends Capability, C1 extends Capability>(
    this: Template<C>,
    transform1: (template: Template<C>) => Template<C1>,
  ): Template<C1>;

  pipe<C extends Capability, C1 extends Capability, C2 extends Capability>(
    this: Template<C>,
    transform1: (template: Template<C>) => Template<C1>,
    transform2: (template: Template<C1>) => Template<C2>,
  ): Template<C2>;

  pipe<C extends Capability, C1 extends Capability, C2 extends Capability, C3 extends Capability>(
    this: Template<C>,
    transform1: (template: Template<C>) => Template<C1>,
    transform2: (template: Template<C1>) => Template<C2>,
    transform3: (template: Template<C2>) => Template<C3>,
  ): Template<C3>;

  pipe<
    C extends Capability,
    C1 extends Capability,
    C2 extends Capability,
    C3 extends Capability,
    C4 extends Capability,
  >(
    this: Template<C>,
    transform1: (template: Template<C>) => Template<C1>,
    transform2: (template: Template<C1>) => Template<C2>,
    transform3: (template: Template<C2>) => Template<C3>,
    transform4: (template: Template<C3>) => Template<C4>,
  ): Template<C4>;

  pipe<
    C extends Capability,
    C1 extends Capability,
    C2 extends Capability,
    C3 extends Capability,
    C4 extends Capability,
    C5 extends Capability,
  >(
    this: Template<C>,
    transform1: (template: Template<C>) => Template<C1>,
    transform2: (template: Template<C1>) => Template<C2>,
    transform3: (template: Template<C2>) => Template<C3>,
    transform4: (template: Template<C3>) => Template<C4>,
    transform5: (template: Template<C4>) => Template<C5>,
  ): Template<C5>;

  pipe<
    C extends Capability,
    C1 extends Capability,
    C2 extends Capability,
    C3 extends Capability,
    C4 extends Capability,
    C5 extends Capability,
    C6 extends Capability,
  >(
    this: Template<C>,
    transform1: (template: Template<C>) => Template<C1>,
    transform2: (template: Template<C1>) => Template<C2>,
    transform3: (template: Template<C2>) => Template<C3>,
    transform4: (template: Template<C3>) => Template<C4>,
    transform5: (template: Template<C4>) => Template<C5>,
    transform6: (template: Template<C5>) => Template<C6>,
  ): Template<C6>;

  pipe<
    C extends Capability,
    C1 extends Capability,
    C2 extends Capability,
    C3 extends Capability,
    C4 extends Capability,
    C5 extends Capability,
    C6 extends Capability,
    C7 extends Capability,
  >(
    this: Template<C>,
    transform1: (template: Template<C>) => Template<C1>,
    transform2: (template: Template<C1>) => Template<C2>,
    transform3: (template: Template<C2>) => Template<C3>,
    transform4: (template: Template<C3>) => Template<C4>,
    transform5: (template: Template<C4>) => Template<C5>,
    transform6: (template: Template<C5>) => Template<C6>,
    transform7: (template: Template<C6>) => Template<C7>,
  ): Template<C7>;

  pipe<
    C extends Capability,
    C1 extends Capability,
    C2 extends Capability,
    C3 extends Capability,
    C4 extends Capability,
    C5 extends Capability,
    C6 extends Capability,
    C7 extends Capability,
    C8 extends Capability,
  >(
    this: Template<C>,
    transform1: (template: Template<C>) => Template<C1>,
    transform2: (template: Template<C1>) => Template<C2>,
    transform3: (template: Template<C2>) => Template<C3>,
    transform4: (template: Template<C3>) => Template<C4>,
    transform5: (template: Template<C4>) => Template<C5>,
    transform6: (template: Template<C5>) => Template<C6>,
    transform7: (template: Template<C6>) => Template<C7>,
    transform8: (template: Template<C7>) => Template<C8>,
  ): Template<C8>;

  pipe(
    this: Template<Capability>,
    ...transforms: ReadonlyArray<(template: Template<Capability>) => Template<Capability>>
  ): Template<Capability> {
    return transforms.reduce((template, transform) => transform(template), this);
  }
}

export type Template<C extends Capability = never> = TemplateClass & {
  readonly [Requirements]?: C;
};

export { TemplateClass as schema };

const append =
  <N extends Capability>(instruction: Instruction) =>
  <T extends Capability>(template: Template<T>): Template<T | N> =>
    new TemplateClass({
      image: template.image,
      name: template.name,
      instructions: [...template.instructions, instruction],
      start: template.start,
    });

type MountNeeds<M> = M extends { readonly _tag: "Cache" }
  ? "run.mount.cache"
  : M extends { readonly _tag: "Tmpfs" }
    ? "run.mount.tmpfs"
    : never;

type RunNeeds<O> =
  | (O extends { readonly mounts: ReadonlyArray<infer M extends Mount> } ? MountNeeds<M> : never)
  | (O extends { readonly network: "none" }
      ? "run.network.none"
      : O extends { readonly network: "host" }
        ? "run.network.host"
        : never);

type CopyNeeds<O> =
  | (O extends { readonly from: string } ? "copy.from" : never)
  | (O extends { readonly chown: string } ? "copy.chown" : never)
  | (O extends { readonly chmod: string } ? "copy.chmod" : never)
  | (O extends { readonly link: true } ? "copy.link" : never);

export const fromImage = (
  image: string,
  options?: { readonly name?: string | undefined },
): Template =>
  new TemplateClass({ image, name: options?.name, instructions: [], start: { cmd: idling } });

export const stage = (image: string, options?: { readonly name?: string | undefined }) =>
  append<"build.stage.multiple">(Instruction.cases.Stage.make({ image, name: options?.name }));

export const run = <
  const O extends {
    readonly mounts?: Array.NonEmptyReadonlyArray<Mount> | undefined;
    readonly network?: "none" | "host" | undefined;
  } = {},
>(
  cmd: string,
  options?: O,
) =>
  append<RunNeeds<O>>(
    Instruction.cases.Run.make({
      cmd,
      mounts: options?.mounts,
      network: options?.network,
    }),
  );

export const copy = <
  const O extends {
    readonly from?: string | undefined;
    readonly chown?: string | undefined;
    readonly chmod?: string | undefined;
    readonly link?: boolean | undefined;
    readonly exclude?: Array.NonEmptyReadonlyArray<string> | undefined;
    readonly parents?: boolean | undefined;
  } = {},
>(
  src: Array.NonEmptyReadonlyArray<string>,
  dest: string,
  options?: O,
) =>
  append<CopyNeeds<O>>(
    Instruction.cases.Copy.make({
      src,
      dest,
      from: options?.from,
      chown: options?.chown,
      chmod: options?.chmod,
      link: options?.link,
      exclude: options?.exclude,
      parents: options?.parents,
    }),
  );

export const env = (env: Record<string, string>) =>
  append<"env.persist">(Instruction.cases.Env.make({ env }));

export const workdir = (path: string) => append<never>(Instruction.cases.Workdir.make({ path }));

export const user = (user: string) => append<never>(Instruction.cases.User.make({ user }));

export const add = (
  src: Array.NonEmptyReadonlyArray<string>,
  dest: string,
  options: {
    readonly chown?: string | undefined;
    readonly chmod?: string | undefined;
    readonly link?: boolean | undefined;
    readonly exclude?: Array.NonEmptyReadonlyArray<string> | undefined;
    readonly keepGitDir?: boolean | undefined;
    readonly checksum?: string | undefined;
  } = {},
) =>
  append<"add">(
    Instruction.cases.Add.make({
      src,
      dest,
      chown: options.chown,
      chmod: options.chmod,
      link: options.link,
      exclude: options.exclude,
      keepGitDir: options.keepGitDir,
      checksum: options.checksum,
    }),
  );

export const arg = (
  name: string,
  options: { readonly default?: string | undefined; readonly global?: boolean | undefined } = {},
) =>
  append<"arg">(
    Instruction.cases.Arg.make({ name, default: options.default, global: options.global }),
  );

export const expose = (
  port: number,
  options: { readonly protocol?: "tcp" | "udp" | "sctp" | undefined } = {},
) => append<"expose">(Instruction.cases.Expose.make({ port, protocol: options.protocol }));

export const healthcheck = (
  cmd: Array.NonEmptyReadonlyArray<string>,
  options: {
    readonly interval?: string | undefined;
    readonly timeout?: string | undefined;
    readonly startPeriod?: string | undefined;
    readonly retries?: number | undefined;
  } = {},
) =>
  append<"healthcheck">(
    Instruction.cases.Healthcheck.make({
      cmd,
      interval: options.interval,
      timeout: options.timeout,
      startPeriod: options.startPeriod,
      retries: options.retries,
    }),
  );

export const disableHealthcheck = () =>
  append<"healthcheck">(Instruction.cases.HealthcheckNone.make({}));

export const label = (labels: Record<string, string>) =>
  append<"label">(Instruction.cases.Label.make({ labels }));

export const shell = (shell: Array.NonEmptyReadonlyArray<string>) =>
  append<"shell">(Instruction.cases.Shell.make({ shell }));

export const stopsignal = (signal: string) =>
  append<"stopsignal">(Instruction.cases.Stopsignal.make({ signal }));

export const volume = (...paths: Array.NonEmptyReadonlyArray<string>) =>
  append<"volume">(Instruction.cases.Volume.make({ paths }));

export const start =
  (cmd: Snapshot["start"]["cmd"], options?: Pick<Snapshot["start"], "ready">) =>
  <T extends Capability>(template: Template<T>): Template<T> =>
    new TemplateClass({
      image: template.image,
      name: template.name,
      instructions: template.instructions,
      start: options?.ready === undefined ? { cmd } : { cmd, ready: options.ready },
    });

const quoted = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`;

type Ready = NonNullable<Snapshot["start"]["ready"]>;

export const waitForFile = (path: string): Ready => ({
  cmd: ["test", "-f", path],
});

export const waitForProcess = (name: string): Ready => ({
  cmd: ["pgrep", name],
});

export const waitForPort = (port: number): Ready => ({
  cmd: ["sh", "-c", `[ -n "$(ss -Htuln sport = :${port})" ]`],
});

export const waitForURL = (url: string, status = 200): Ready => ({
  cmd: ["sh", "-c", `curl -s -o /dev/null -w "%{http_code}" ${quoted(url)} | grep -q "${status}"`],
});

export const waitForTimeout = (seconds: number): Ready => ({
  cmd: ["sleep", String(seconds)],
});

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
      .filter((part): part is string => part !== undefined)
      .join(" "),
  );

export const available = (...programs: Array.NonEmptyReadonlyArray<string>) =>
  run(programs.map((program) => `command -v ${quoted(program)}`).join(" && "));

const parts = (values: ReadonlyArray<string>): string => values.join(",");

const given = (value: string | number | undefined, key: string): ReadonlyArray<string> =>
  value === undefined ? [] : [`${key}=${value}`];

const mountFlag = (mount: Mount): string =>
  Mount.match(mount, {
    Cache: ({ target, id, sharing }) =>
      `--mount=${parts(["type=cache", `target=${target}`, ...given(id, "id"), ...given(sharing, "sharing")])}`,
    Tmpfs: ({ target, size }) =>
      `--mount=${parts(["type=tmpfs", `target=${target}`, ...given(size, "size")])}`,
  });

const assignments = (record: Record<string, string>): string =>
  Object.keys(record)
    .sort()
    .map((key) => `${key}=${JSON.stringify(record[key])}`)
    .join(" ");

interface CopyFlags {
  readonly from?: string | undefined;
  readonly chown?: string | undefined;
  readonly chmod?: string | undefined;
  readonly link?: boolean | undefined;
  readonly exclude?: ReadonlyArray<string> | undefined;
  readonly parents?: boolean | undefined;
  readonly keepGitDir?: boolean | undefined;
  readonly checksum?: string | undefined;
}

const copyFlags = ({
  from,
  chown,
  chmod,
  link,
  exclude,
  parents,
  keepGitDir,
  checksum,
}: CopyFlags): ReadonlyArray<string> => [
  ...given(from, "--from"),
  ...given(chown, "--chown"),
  ...given(chmod, "--chmod"),
  ...(link === true ? ["--link"] : []),
  ...(exclude ?? []).map((pattern) => `--exclude=${pattern}`),
  ...(parents === true ? ["--parents"] : []),
  ...(keepGitDir === true ? ["--keep-git-dir=true"] : []),
  ...given(checksum, "--checksum"),
];

const copyLike = (
  instruction: "ADD" | "COPY",
  flags: ReadonlyArray<string>,
  src: ReadonlyArray<string>,
  dest: string,
): string => [instruction, ...flags, JSON.stringify([...src, dest])].join(" ");

const render = (instruction: Instruction): string =>
  Instruction.match(instruction, {
    Run: ({ cmd, mounts, network }) =>
      [
        "RUN",
        ...(mounts ?? []).map(mountFlag),
        ...(network === undefined ? [] : [`--network=${network}`]),
        cmd,
      ].join(" "),
    Copy: ({ src, dest, ...flags }) => copyLike("COPY", copyFlags(flags), src, dest),
    Add: ({ src, dest, ...flags }) => copyLike("ADD", copyFlags(flags), src, dest),
    Env: ({ env }) => `ENV ${assignments(env)}`,
    Workdir: ({ path }) => `WORKDIR ${path}`,
    User: ({ user }) => `USER ${user}`,
    Arg: ({ name, default: value }) =>
      value === undefined ? `ARG ${name}` : `ARG ${name}=${value}`,
    Expose: ({ port, protocol }) => `EXPOSE ${port}${protocol === undefined ? "" : `/${protocol}`}`,
    Healthcheck: ({ cmd, interval, timeout, startPeriod, retries }) =>
      [
        "HEALTHCHECK",
        ...given(interval, "--interval"),
        ...given(timeout, "--timeout"),
        ...given(startPeriod, "--start-period"),
        ...given(retries, "--retries"),
        "CMD",
        JSON.stringify(cmd),
      ].join(" "),
    HealthcheckNone: () => "HEALTHCHECK NONE",
    Label: ({ labels }) => `LABEL ${assignments(labels)}`,
    Shell: ({ shell }) => `SHELL ${JSON.stringify(shell)}`,
    Stopsignal: ({ signal }) => `STOPSIGNAL ${signal}`,
    Volume: ({ paths }) => `VOLUME ${JSON.stringify(paths)}`,
    Stage: ({ image, name }) => `FROM ${image}${name === undefined ? "" : ` AS ${name}`}`,
  });

const globalArg = (instruction: Instruction): boolean =>
  Predicate.isTagged(instruction, "Arg") && instruction.global === true;

export const toContainerfile = (template: Template<Capability>): string => {
  const lines = [
    ...template.instructions.filter(globalArg).map(render),
    `FROM ${template.image}${template.name === undefined ? "" : ` AS ${template.name}`}`,
    ...template.instructions.filter((instruction) => !globalArg(instruction)).map(render),
    `CMD ${JSON.stringify(template.start.cmd)}`,
  ];

  return `${lines.join("\n")}\n`;
};

export const requirements = (template: Template<Capability>): ReadonlyArray<Capability> =>
  [...new Set(template.instructions.flatMap(requirementsOf))].sort();
