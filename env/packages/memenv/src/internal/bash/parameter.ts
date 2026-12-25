import { Effect } from "effect";
import { type ParameterExpansionPart, parse, type Word } from "unbash";

import { defined, type State, unsupported, value } from "#/internal/bash/shell.ts";

export const parameterValue = (state: State, name: string) =>
  name === "@" ? state.frame.args : value(state, name);

export const parameter = (part: ParameterExpansionPart) => {
  const { operation, prefix } = part;

  if (
    prefix === "!" ||
    (prefix && operation) ||
    (operation &&
      operation.type !== "Remove" &&
      (operation.type !== "Default" || !["-", ":-", "+", ":+"].includes(operation.operator)))
  )
    throw new SyntaxError("unsupported expansion: " + part.text);
};

export const subscript = (word: Word) =>
  Effect.try({
    try: () => {
      const script = parse("((" + word.text + "))");
      const command = script.commands[0]?.command;

      if (
        script.errors?.length ||
        script.commands.length !== 1 ||
        command?.type !== "ArithmeticCommand" ||
        !command.expression
      )
        throw new SyntaxError();

      return command.expression;
    },
    catch: () => unsupported("array index: " + word.text),
  });

const elements = (state: State, name: string) => {
  const result: Array<string> = [];
  const first = state.variables.get(name);
  const array = state.arrays.get(name);

  if (first !== undefined) result.push(first);

  if (array) {
    for (const [, text] of Array.from(array.entries).sort(([a], [b]) => a - b)) result.push(text);
  }

  return result;
};

export const select = (
  state: State,
  part: ParameterExpansionPart,
  index?: number,
): string | Word | ReadonlyArray<string> => {
  const { parameter: name, operation, prefix } = part;
  const all = part.index?.text === "@" || part.index?.text === "*";

  const selected = all
    ? elements(state, name)
    : index === undefined
      ? parameterValue(state, name)
      : index === 0
        ? state.variables.get(name)
        : state.arrays.get(name)?.entries.get(index);

  if (prefix === "#") {
    if (name === "*" || name === "@") return String(state.frame.args.length);

    return String(Array.from(selected ?? "").length);
  }

  const text =
    part.index?.text === "*" && Array.isArray(selected)
      ? selected.join(state.variables.get("IFS")?.slice(0, 1) ?? " ")
      : (selected ?? "");

  if (operation?.type !== "Default") return text;

  const present = operation.operator.startsWith(":")
    ? text.length !== 0
    : part.index
      ? selected !== undefined
      : defined(state, name);

  if (operation.operator.endsWith("+")) return present ? operation.operand : "";

  return present ? text : operation.operand;
};
