import { Array, type Pipeable, Schema } from "effect";

import { Capability } from "#/build/Capability.ts";
import { Instruction } from "#/build/Instruction.ts";
import { Mount } from "#/build/Mount.ts";

const Requirements: unique symbol = Symbol("Instructions.Requirements");

class InstructionsClass extends Schema.Class<
  InstructionsClass,
  Pipeable.Pipeable & { readonly brand: unique symbol }
>("Instructions")({
  instructions: Schema.Array(Instruction),
}) {}

export interface Instructions<C extends Capability = never> {
  readonly instructions: ReadonlyArray<Instruction>;
  readonly [Requirements]: (requirements: C) => C;
}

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
  | (O extends { readonly link: true } ? "copy.link" : never)
  | (O extends { readonly exclude: ReadonlyArray<string> } ? "copy.exclude" : never)
  | (O extends { readonly parents: true } ? "copy.parents" : never);

const fromInstructions = <C extends Capability>(
  instructions: ReadonlyArray<Instruction>,
): Instructions<C> => {
  const requirements = (value: C): C => value;

  return Object.assign(new InstructionsClass({ instructions }), {
    [Requirements]: requirements,
  });
};

type InstructionSequence = {
  readonly instructions: ReadonlyArray<Instruction>;
};

type RequirementsOf<I> = I extends Instructions<infer C> ? C : never;

export const make = <const I extends ReadonlyArray<InstructionSequence>>(
  ...sequences: I
): Instructions<RequirementsOf<I[number]>> =>
  fromInstructions<RequirementsOf<I[number]>>(
    sequences.flatMap(({ instructions }) => instructions),
  );

export const stage = (image: string, options?: { readonly name?: string | undefined }) =>
  fromInstructions<"build.stage.multiple">([
    Instruction.cases.Stage.make({ image, name: options?.name }),
  ]);

export const run = <
  const O extends {
    readonly mounts?: Array.NonEmptyReadonlyArray<Mount> | undefined;
    readonly network?: "none" | "host" | undefined;
  } = {},
>(
  cmd: string,
  options?: O,
) =>
  fromInstructions<RunNeeds<O>>([
    Instruction.cases.Run.make({
      cmd,
      mounts: options?.mounts,
      network: options?.network,
    }),
  ]);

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
  fromInstructions<CopyNeeds<O>>([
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
  ]);

export const env = (env: Record<string, string>) =>
  fromInstructions<"env.persist">([Instruction.cases.Env.make({ env })]);

export const workdir = (path: string) =>
  fromInstructions<never>([Instruction.cases.Workdir.make({ path })]);

export const user = (user: string) =>
  fromInstructions<never>([Instruction.cases.User.make({ user })]);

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
  fromInstructions<"add">([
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
  ]);

export const arg = (
  name: string,
  options: { readonly default?: string | undefined; readonly global?: boolean | undefined } = {},
) =>
  fromInstructions<"arg">([
    Instruction.cases.Arg.make({ name, default: options.default, global: options.global }),
  ]);

export const expose = (
  port: number,
  options: { readonly protocol?: "tcp" | "udp" | "sctp" | undefined } = {},
) =>
  fromInstructions<"expose">([Instruction.cases.Expose.make({ port, protocol: options.protocol })]);

export const healthcheck = (
  cmd: Array.NonEmptyReadonlyArray<string>,
  options: {
    readonly interval?: string | undefined;
    readonly timeout?: string | undefined;
    readonly startPeriod?: string | undefined;
    readonly retries?: number | undefined;
  } = {},
) =>
  fromInstructions<"healthcheck">([
    Instruction.cases.Healthcheck.make({
      cmd,
      interval: options.interval,
      timeout: options.timeout,
      startPeriod: options.startPeriod,
      retries: options.retries,
    }),
  ]);

export const disableHealthcheck = () =>
  fromInstructions<"healthcheck">([Instruction.cases.HealthcheckNone.make({})]);

export const label = (labels: Record<string, string>) =>
  fromInstructions<"label">([Instruction.cases.Label.make({ labels })]);

export const shell = (shell: Array.NonEmptyReadonlyArray<string>) =>
  fromInstructions<"shell">([Instruction.cases.Shell.make({ shell })]);

export const stopsignal = (signal: string) =>
  fromInstructions<"stopsignal">([Instruction.cases.Stopsignal.make({ signal })]);

export const volume = (...paths: Array.NonEmptyReadonlyArray<string>) =>
  fromInstructions<"volume">([Instruction.cases.Volume.make({ paths })]);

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
      .filter((part): part is string => part !== undefined)
      .join(" "),
  );

export const available = (...programs: Array.NonEmptyReadonlyArray<string>) =>
  run(programs.map((program) => `command -v ${quoted(program)}`).join(" && "));
