import { Match } from "effect";
import type { ParameterExpansionPart, Word } from "unbash";

import { type State, value } from "#/internal/bash/shell.ts";

type Parameter = (state: State) => string | Word;

const unsupported = (part: ParameterExpansionPart): never => {
  throw new SyntaxError(`unsupported expansion: ${part.text}`);
};

export const parameter = Match.type<ParameterExpansionPart>().pipe(
  Match.withReturnType<Parameter>(),
  Match.whenOr({ index: Match.defined }, { prefix: "!" }, unsupported),
  Match.when(
    { prefix: "#", operation: undefined },
    ({ parameter }) =>
      (state) =>
        String(Array.from(value(state, parameter)).length),
  ),
  Match.when(
    { operation: undefined },
    ({ parameter }) =>
      (state) =>
        value(state, parameter),
  ),
  Match.when(
    { operation: { type: "Default", operator: "-" } },
    ({ parameter, operation }) =>
      (state) =>
        state.variables.has(parameter) ? value(state, parameter) : operation.operand,
  ),
  Match.when(
    { operation: { type: "Default", operator: ":-" } },
    ({ parameter, operation }) =>
      (state) =>
        value(state, parameter) || operation.operand,
  ),
  Match.when(
    { operation: { type: "Default", operator: "+" } },
    ({ parameter, operation }) =>
      (state) =>
        state.variables.has(parameter) ? operation.operand : "",
  ),
  Match.when(
    { operation: { type: "Default", operator: ":+" } },
    ({ parameter, operation }) =>
      (state) =>
        value(state, parameter) ? operation.operand : "",
  ),
  Match.orElse(unsupported),
);
