import { Array, Schema } from "effect";

import { Capability } from "#/Capability.ts";
import { Instruction, requirements as requirementsOf } from "#/Instruction.ts";
import { Mount } from "#/Mount.ts";

// A sandbox idles until a terminal spawns a command, so a template that says
// nothing else keeps it alive.
const idling: Array.NonEmptyReadonlyArray<string> = ["sleep", "infinity"];

// The capabilities a template demands, carried in the type only: a helper that
// names a parameter answers a template that demands one more, so the demand is
// written once, where the parameter is read.
declare const Requirements: unique symbol;

class TemplateClass extends Schema.Class<TemplateClass, { readonly brand: unique symbol }>(
  "Template",
)({
  image: Schema.String,
  instructions: Schema.Array(Instruction),
  // The command the environment runs, and how a provider knows it is up.
  start: Schema.Struct({
    cmd: Schema.NonEmptyArray(Schema.String),
    ready: Schema.optional(Schema.String),
  }),
}) {
  // Every helper takes a template and answers the next one, so a pipe threads a
  // template and nothing else. Each stage reads its input off the value it is
  // applied to, which is what lets the demanded capabilities accumulate.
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

// What `Schema.decode` answers. A decoded template demands nothing in its type,
// so the runtime check is what a template from a trajectory meets.
export { TemplateClass as schema };

const append =
  <N extends Capability>(instruction: Instruction) =>
  <T extends Capability>(template: Template<T>): Template<T | N> =>
    new TemplateClass({
      image: template.image,
      instructions: [...template.instructions, instruction],
      start: template.start,
    });

// A mount asks for the capability of its own kind, and the option that names it
// is what demands it.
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
  | (O extends { readonly chown: string } ? "copy.chown" : never)
  | (O extends { readonly chmod: string } ? "copy.chmod" : never)
  | (O extends { readonly link: true } ? "copy.link" : never);

type StartNeeds<O> = O extends { readonly ready: string } ? "start.ready" : never;

export const fromImage = (image: string): Template =>
  new TemplateClass({ image, instructions: [], start: { cmd: idling } });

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
    readonly chown?: string | undefined;
    readonly chmod?: string | undefined;
    readonly link?: boolean | undefined;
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
      chown: options?.chown,
      chmod: options?.chmod,
      link: options?.link,
    }),
  );

export const env = (env: Record<string, string>) =>
  append<"env.persist">(Instruction.cases.Env.make({ env }));

export const workdir = (path: string) => append<never>(Instruction.cases.Workdir.make({ path }));

export const user = (user: string) => append<never>(Instruction.cases.User.make({ user }));

export const start =
  <const O extends { readonly ready?: string | undefined } = {}>(
    cmd: Array.NonEmptyReadonlyArray<string>,
    options?: O,
  ) =>
  <T extends Capability>(template: Template<T>): Template<T | StartNeeds<O>> =>
    new TemplateClass({
      image: template.image,
      instructions: template.instructions,
      start: options?.ready === undefined ? { cmd } : { cmd, ready: options.ready },
    });

// Package names and URLs come from callers, so every interpolated value is
// quoted before it reaches the shell.
const quoted = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`;

// `apt-get update` shares the `RUN` with the install so a stale list cannot be
// reused from an earlier layer, and the lists are dropped before the layer
// closes. `DEBIAN_FRONTEND` is set on the install command only: an `ENV` would
// keep it in the image for every later command.
export const aptInstall = (...packages: Array.NonEmptyReadonlyArray<string>) =>
  run(
    `apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ${packages.map(quoted).join(" ")} && rm -rf /var/lib/apt/lists/*`,
  );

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

const given = (value: string | undefined, key: string): ReadonlyArray<string> =>
  value === undefined ? [] : [`${key}=${value}`];

const mountFlag = (mount: Mount): string =>
  Mount.match(mount, {
    Cache: ({ target, id, sharing }) =>
      `--mount=${parts(["type=cache", `target=${target}`, ...given(id, "id"), ...given(sharing, "sharing")])}`,
    Tmpfs: ({ target, size }) =>
      `--mount=${parts(["type=tmpfs", `target=${target}`, ...given(size, "size")])}`,
  });

const render = (instruction: Instruction): string =>
  Instruction.match(instruction, {
    Run: ({ cmd, mounts, network }) =>
      [
        "RUN",
        ...(mounts ?? []).map(mountFlag),
        ...(network === undefined ? [] : [`--network=${network}`]),
        cmd,
      ].join(" "),
    Copy: ({ src, dest, chown, chmod, link }) =>
      [
        "COPY",
        ...(chown === undefined ? [] : [`--chown=${chown}`]),
        ...(chmod === undefined ? [] : [`--chmod=${chmod}`]),
        ...(link === true ? ["--link"] : []),
        JSON.stringify([...src, dest]),
      ].join(" "),
    Env: ({ env }) =>
      `ENV ${Object.keys(env)
        .sort()
        .map((key) => `${key}=${JSON.stringify(env[key])}`)
        .join(" ")}`,
    Workdir: ({ path }) => `WORKDIR ${path}`,
    User: ({ user }) => `USER ${user}`,
  });

// The text a container tool reads. It carries the parameters as written, so it
// is only meaningful for a backend that covers the template's requirements.
// `ready` has no Containerfile syntax, so it is written as a comment instead of
// being dropped: the text stays the whole description.
export const toContainerfile = (template: Template<Capability>): string => {
  const lines = [
    `FROM ${template.image}`,
    ...template.instructions.map(render),
    `CMD ${JSON.stringify(template.start.cmd)}`,
    ...(template.start.ready === undefined ? [] : [`# ready: ${template.start.ready}`]),
  ];

  return `${lines.join("\n")}\n`;
};

const readiness = (start: TemplateClass["start"]): ReadonlyArray<Capability> =>
  start.ready === undefined ? [] : ["start.ready"];

// What a backend must be able to execute. Requirements come from the
// instructions and the start directive, and the order is stable so errors read
// alike.
export const requirements = (template: Template<Capability>): ReadonlyArray<Capability> =>
  [
    ...new Set([...template.instructions.flatMap(requirementsOf), ...readiness(template.start)]),
  ].sort();
