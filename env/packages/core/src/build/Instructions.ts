import { Schema } from "effect";

import type { Capability } from "#/build/Containerfile.ts";
import * as Instruction from "#/build/Instruction.ts";

declare const Requirements: unique symbol;

export interface Instructions<C extends Capability = never> {
  readonly instructions: ReadonlyArray<Instruction.Instruction>;
  readonly [Requirements]?: C;
}

const InstructionList = Schema.Array(Instruction.Instruction);

export const make = <C extends ReadonlyArray<Capability>>(
  ...sequences: { [K in keyof C]: Instruction.Instruction<C[K]> | Instructions<C[K]> }
): Instructions<C[number]> => {
  const instructions = sequences.flatMap((sequence) =>
    "instructions" in sequence ? sequence.instructions : [sequence],
  );

  return { instructions: InstructionList.make(instructions) };
};
