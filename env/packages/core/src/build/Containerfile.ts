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

class ContainerfileSchema extends Schema.Class<ContainerfileSchema, Pipeable.Pipeable>(
  "Containerfile",
)({
  image: Schema.String,
  name: Schema.optional(Schema.String),
  instructions: Schema.Array(Instruction.Instruction),
}) {}

export type Containerfile<C extends Capability = never> = ContainerfileSchema &
  Instructions.Instructions<C>;

export type Any = Containerfile<Capability>;

export const Containerfile = ContainerfileSchema;

export const make = <C extends ReadonlyArray<Capability>>(
  base: string | Pick<Containerfile, "image" | "name">,
  ...instructions: { [K in keyof C]: Instruction.Instruction<C[K]> }
): Containerfile<C[number]> => {
  const { image, name } = Predicate.isString(base) ? { image: base } : base;

  return new Containerfile({ image, name, instructions });
};

export const append =
  <N extends Capability>({ instructions }: Instructions.Instructions<N>) =>
  <C extends Capability>(self: Containerfile<C>): Containerfile<C | N> =>
    Object.assign(Object.create(Containerfile.prototype), self, {
      instructions: [...self.instructions, ...instructions],
    });

export const toContainerfile = (containerfile: Any): string => {
  const globals: Array<string> = [];
  const lines = [Instruction.render(Instruction.stage(containerfile.image, containerfile))];

  for (const instruction of containerfile.instructions) {
    const global = Predicate.isTagged(instruction, "Arg") && instruction.global;
    const target = global ? globals : lines;

    target.push(Instruction.render(instruction));
  }

  return [...globals, ...lines, ""].join("\n");
};

export const requirements = (containerfile: Any): ReadonlyArray<Capability> =>
  [...new Set(Iterable.flatMap(containerfile.instructions, Instruction.requirements))].sort();
