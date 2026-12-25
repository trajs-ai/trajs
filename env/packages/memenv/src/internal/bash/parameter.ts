import type { ParameterExpansionPart, Word } from "unbash";

import { defined, type State, value } from "#/internal/bash/shell.ts";

type Parameter = (state: State) => string | Word | ReadonlyArray<string>;

export const parameterValue = (state: State, name: string) =>
  name === "@" ? state.frame.args : value(state, name);

export const parameter = (part: ParameterExpansionPart): Parameter => {
  const { parameter: name, operation, prefix } = part;

  if (part.index || prefix === "!" || (prefix && operation))
    throw new SyntaxError("unsupported expansion: " + part.text);

  if (prefix === "#")
    return (state) =>
      String(
        name === "@" || name === "*"
          ? state.frame.args.length
          : Array.from(value(state, name)).length,
      );

  if (!operation) return (state) => parameterValue(state, name);

  if (operation.type !== "Default" || !["-", ":-", "+", ":+"].includes(operation.operator))
    throw new SyntaxError("unsupported expansion: " + part.text);

  return (state) => {
    const present = operation.operator.startsWith(":")
      ? !!value(state, name)
      : defined(state, name);

    if (operation.operator.endsWith("+")) return present ? operation.operand : "";

    return present ? parameterValue(state, name) : operation.operand;
  };
};
