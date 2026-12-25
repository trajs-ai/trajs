import { Effect, Predicate } from "effect";
import {
  type ArithmeticExpression,
  type ParameterExpansionPart,
  type ParameterRemoveOperation,
  parse,
  type SimpleExpansionPart,
  type Word,
} from "unbash";

import type { Piece } from "#/internal/bash/fields.ts";
import { defined, type Execution, type State, unsupported, value } from "#/internal/bash/shell.ts";

type Parameter<R> = Execution<R, ReadonlyArray<Piece>>;

export const subscript = <R>(
  { text }: Word,
  arithmetic: (expression: ArithmeticExpression) => Execution<R, bigint>,
): Execution<R> => {
  const script = parse("((" + text + "))");
  const command = script.commands[0]?.command;

  if (
    script.errors?.length ||
    script.commands.length !== 1 ||
    script.commands[0].background ||
    command?.type !== "ArithmeticCommand" ||
    !command.expression ||
    /^\s*-\s*[1-9]\d*\s*$/.test(text)
  )
    throw new SyntaxError("unsupported array index: " + text);

  const evaluate = arithmetic(command.expression);

  return Effect.fnUntraced(function* (state) {
    const n = Number(yield* evaluate(state));

    if (!Number.isSafeInteger(n) || n < 0) return yield* unsupported("array index: " + text);

    return n;
  });
};

const elements = <R>(state: State<R>, name: string) => {
  const result: Array<string> = [];
  const first = state.variables.get(name);
  const array = state.arrays.get(name);

  if (first !== undefined) result.push(first);

  if (array) {
    for (const [, text] of Array.from(array.entries).sort(([a], [b]) => a - b)) result.push(text);
  }

  return result;
};

const select = <R>(
  name: string,
  index: Word | undefined,
  compile: (word: Word) => Execution<R>,
): Execution<R, string | ReadonlyArray<string> | undefined> => {
  if (!index)
    return (state) => Effect.sync(() => (name === "@" ? state.frame.args : value(state, name)));

  if (index.text === "@" || index.text === "*")
    return (state) => Effect.sync(() => elements(state, name));

  const evaluate = compile(index);

  return (state) =>
    evaluate(state).pipe(
      Effect.map((i) =>
        i === 0 ? state.variables.get(name) : state.arrays.get(name)?.entries.get(i),
      ),
    );
};

export const parameter = <R>(
  part: ParameterExpansionPart | SimpleExpansionPart,
  kind: "literal" | "split",
  compile: (operand: Word) => Parameter<R>,
  index: (word: Word) => Execution<R>,
  pattern: (word: Word, operator: ParameterRemoveOperation["operator"]) => Execution<R, RegExp>,
): Parameter<R> => {
  const name = part.type === "SimpleExpansion" ? part.text.slice(1) : part.parameter;

  if (!/^(?:[a-zA-Z_]\w*|\d+|[?@*#])$/.test(name))
    throw new SyntaxError("unsupported expansion: " + part.text);

  const { operation, prefix, index: key } = part.type === "ParameterExpansion" ? part : {};

  if (prefix === "!" || (prefix && operation) || (key && !/^[a-zA-Z_]\w*$/.test(name)))
    throw new SyntaxError("unsupported expansion: " + part.text);

  const read = select(name, key, index);

  if (prefix === "#")
    return Effect.fnUntraced(function* (state) {
      const selected = (yield* read(state)) ?? "";

      const length =
        name === "@" || name === "*"
          ? state.frame.args.length
          : Predicate.isString(selected)
            ? Array.from(selected).length
            : selected.length;

      return [{ text: String(length), kind }];
    });

  if (prefix !== undefined)
    throw new SyntaxError("unsupported parameter prefix: " + (prefix satisfies never));

  const join = key?.text === "*";
  const indexed = key !== undefined;

  const expand = (
    state: State<R>,
    selected: string | ReadonlyArray<string>,
  ): ReadonlyArray<Piece> => {
    if (Predicate.isString(selected)) return [{ text: selected, kind }];

    if (join)
      return [{ text: selected.join(state.variables.get("IFS")?.slice(0, 1) ?? " "), kind }];

    return selected.map((text, i) => ({ text, kind, boundary: i > 0 }));
  };

  if (!operation)
    return (state) => read(state).pipe(Effect.map((selected) => expand(state, selected ?? "")));

  if (operation.type === "Remove") {
    const regex = pattern(operation.operand, operation.operator);
    const replacement = operation.operator.startsWith("%") ? "$1" : "";

    return Effect.fnUntraced(function* (state) {
      const selected = (yield* read(state)) ?? "";
      const re = yield* regex(state);
      const remove = (text: string) => text.replace(re, replacement);

      return expand(state, Predicate.isString(selected) ? remove(selected) : selected.map(remove));
    });
  }

  if (operation.type !== "Default" || !["-", ":-", "+", ":+"].includes(operation.operator))
    throw new SyntaxError("unsupported expansion: " + part.text);

  const operand = compile(operation.operand);
  const nonempty = operation.operator.startsWith(":");
  const alternate = operation.operator.endsWith("+");

  return Effect.fnUntraced(function* (state) {
    const selected = yield* read(state);

    const present = nonempty
      ? !!selected?.length
      : indexed
        ? selected !== undefined
        : defined(state, name);

    if (alternate) return present ? yield* operand(state) : [{ text: "", kind }];

    if (present) return expand(state, selected ?? "");

    return yield* operand(state);
  });
};
