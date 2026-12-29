import { Iterable, type Pipeable, Predicate, Schema } from "effect";

import * as Instruction from "#/build/Instruction.ts";
import type * as Instructions from "#/build/Instructions.ts";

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
  "run.mount.cache",
  "run.mount.tmpfs",
  "run.network.host",
  "run.network.none",
  "shell",
  "stopsignal",
  "volume",
]);

export type Capability = typeof Capability.Type;

const Command = Schema.TupleWithRest(Schema.Tuple([Schema.NonEmptyString]), [Schema.String]);
const Ready = Schema.Struct({ cmd: Command });
const Start = Schema.Struct({ cmd: Command, ready: Schema.optional(Ready) });

class ContainerfileSchema extends Schema.Class<ContainerfileSchema, Pipeable.Pipeable>(
  "Containerfile",
)({
  image: Schema.String,
  name: Schema.optional(Schema.String),
  instructions: Schema.Array(Instruction.Instruction),
  start: Start,
}) {}

export type Containerfile<C extends Capability = never> = ContainerfileSchema &
  Instructions.Instructions<C>;

export type Any = Containerfile<Capability>;

export const Containerfile = ContainerfileSchema;

type Update<N extends Capability> = <C extends Capability>(
  self: Containerfile<C>,
) => Containerfile<C | N>;

// Callers validate the changed fields so existing instructions need no second pass.
const update = <C extends Capability>(
  self: Containerfile<C>,
  fields: Partial<Pick<Containerfile, "instructions" | "start">>,
): Containerfile<C> => Object.assign(Object.create(Containerfile.prototype), self, fields);

export const make = <C extends ReadonlyArray<Capability>>(
  base: string | Pick<Containerfile, "image" | "name">,
  ...instructions: { [K in keyof C]: Instruction.Instruction<C[K]> }
): Containerfile<C[number]> => {
  const { image, name } = Predicate.isString(base) ? { image: base } : base;

  return new Containerfile({ image, name, instructions, start: { cmd: ["sleep", "infinity"] } });
};

export const append =
  <C extends Capability>({ instructions }: Instructions.Instructions<C>): Update<C> =>
  (self) =>
    update(self, { instructions: [...self.instructions, ...instructions] });

export const start =
  (cmd: typeof Command.Type, options?: Pick<typeof Start.Type, "ready">): Update<never> =>
  (self) => {
    const start = Start.make(
      options?.ready === undefined ? { cmd } : { cmd, ready: options.ready },
    );

    return update(self, { start });
  };

const quoted = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`;

export const waitForFile = (path: string): typeof Ready.Type => ({
  cmd: ["test", "-f", path],
});

export const waitForProcess = (name: string): typeof Ready.Type => ({
  cmd: ["pgrep", name],
});

export const waitForPort = (port: number): typeof Ready.Type => ({
  cmd: ["sh", "-c", `[ -n "$(ss -Htuln sport = :${port})" ]`],
});

export const waitForURL = (url: string, status = 200): typeof Ready.Type => ({
  cmd: ["sh", "-c", `curl -s -o /dev/null -w "%{http_code}" ${quoted(url)} | grep -q "${status}"`],
});

export const waitForTimeout = (seconds: number): typeof Ready.Type => ({
  cmd: ["sleep", String(seconds)],
});

export const toContainerfile = (containerfile: Containerfile<Capability>): string => {
  const globals: Array<string> = [];
  const lines = [Instruction.render(Instruction.stage(containerfile.image, containerfile))];

  for (const instruction of containerfile.instructions) {
    const global = Predicate.isTagged(instruction, "Arg") && instruction.global;
    const target = global ? globals : lines;

    target.push(Instruction.render(instruction));
  }

  return [...globals, ...lines, `CMD ${JSON.stringify(containerfile.start.cmd)}`, ""].join("\n");
};

export const requirements = (containerfile: Containerfile<Capability>): ReadonlyArray<Capability> =>
  [...new Set(Iterable.flatMap(containerfile.instructions, Instruction.requirements))].sort();
