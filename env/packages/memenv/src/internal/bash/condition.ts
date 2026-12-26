import { resolve } from "node:path/posix";

import { FileSystemEnv } from "@trajs/env";
import { Effect } from "effect";
import type { TestExpression } from "unbash";

import type { Expand } from "#/internal/bash/expansion.ts";
import {
  defined,
  type Evaluation,
  type Execution,
  failure,
  type State,
  unsupported,
} from "#/internal/bash/shell.ts";

const comparisons = new Map<string, (a: bigint, b: bigint) => boolean>([
  ["-eq", (a, b) => a === b],
  ["-ne", (a, b) => a !== b],
  ["-lt", (a, b) => a < b],
  ["-le", (a, b) => a <= b],
  ["-gt", (a, b) => a > b],
  ["-ge", (a, b) => a >= b],
]);

const invert = (status: number) => (status === 2 ? 2 : Number(status === 0));

const stat = <R>(state: State<R>, name: string) => {
  if (!name) return Effect.undefined;

  const path = resolve(state.directory, name);

  if (path === "/dev/null" || path === "/dev/stdin" || path === "/dev/stdout")
    return Effect.succeed({ type: "device", size: 0 });

  return FileSystemEnv.FileSystemEnv.use((fs) => fs.stat(path)).pipe(
    Effect.catchTag("FileSystemError", () => Effect.undefined),
  );
};

type Unary = <R>(state: State<R>, operand: string) => Evaluation<never>;

const file = (check: (entry: Effect.Success<ReturnType<typeof stat>>) => boolean): Unary =>
  Effect.fnUntraced(function* (state, operand) {
    const entry = yield* stat(state, operand);

    return Number(!check(entry));
  });

const exists = file(Boolean);

const indexed = /^[a-zA-Z_]\w*\[.*\]$/s;

const unary = new Map<string, Unary>([
  ["-n", (_, operand) => Effect.succeed(Number(!operand))],
  ["-z", (_, operand) => Effect.succeed(Number(!!operand))],
  [
    "-v",
    (state, operand) =>
      indexed.test(operand)
        ? Effect.fail(unsupported("array subscript: " + operand))
        : Effect.succeed(Number(!defined(state, operand))),
  ],
  ["-e", exists],
  ["-a", exists],
  ["-d", file((entry) => entry?.type === "directory")],
  ["-f", file((entry) => entry?.type === "file")],
  ["-s", file((entry) => !!entry?.size)],
]);

const strings = new Map<string, (a: string, b: string) => boolean>([
  ["=", (a, b) => a === b],
  ["==", (a, b) => a === b],
  ["!=", (a, b) => a !== b],
  ["<", (a, b) => a < b],
  [">", (a, b) => a > b],
]);

export const test = <R>(state: State<R>, args: ReadonlyArray<string>): Evaluation<never> => {
  if (!args.length) return Effect.succeed(1);

  if (args.length === 1) return Effect.succeed(Number(!args[0]));

  if (args.length === 3) {
    const [left, op, right] = args;
    const compare = strings.get(op);

    if (compare) return Effect.succeed(Number(!compare(left, right)));

    const numeric = comparisons.get(op);

    if (numeric) {
      if (![left, right].every((text) => /^[+-]?\d+$/.test(text.trim())))
        return failure("test: integer expression expected", 2);

      return Effect.succeed(Number(!numeric(BigInt(left), BigInt(right))));
    }
  }

  if (args[0] === "!") return test(state, args.slice(1)).pipe(Effect.map(invert));

  if (args.length === 2) {
    const check = unary.get(args[0]);

    return check ? check(state, args[1]) : Effect.fail(unsupported("test operator: " + args[0]));
  }

  return Effect.fail(unsupported("test expression"));
};

export const make = <R>({ scalar, matches, numeric }: Expand<R>) => {
  const condition = (node: TestExpression): Execution<R> => {
    const { type } = node;

    switch (type) {
      case "TestGroup":
        return condition(node.expression);
      case "TestNot": {
        const operand = condition(node.operand);

        return node.negations.length % 2 === 0
          ? operand
          : (state) => operand(state).pipe(Effect.map(invert));
      }

      case "TestLogical": {
        const { operator } = node;

        if (operator !== "&&" && operator !== "||")
          throw new SyntaxError("unsupported test operator: " + (operator satisfies never));

        const expected = operator === "&&" ? 0 : 1;
        const operands = node.operands.map(condition);

        return Effect.fnUntraced(function* (state) {
          for (const operand of operands) {
            const status = yield* operand(state);

            if (status !== expected) return status;
          }

          return expected;
        });
      }

      case "TestUnary": {
        const check = unary.get(node.operator);

        if (!check) throw new SyntaxError("unsupported test operator: " + node.operator);

        if (node.operator === "-v" && indexed.test(node.operand.value))
          throw new SyntaxError("unsupported array subscript: " + node.operand.text);

        const operand = scalar(node.operand);

        return (state) => operand(state).pipe(Effect.flatMap((text) => check(state, text)));
      }

      case "TestBinary": {
        const op = node.operator;
        const compare = comparisons.get(op);

        if (compare) return numeric(node.left, node.right, compare);

        const left = scalar(node.left);

        if (op === "=" || op === "==" || op === "!=") {
          const pattern = matches(node.right);
          const negate = op === "!=";

          return Effect.fnUntraced(function* (state) {
            const text = yield* left(state);
            const matched = yield* pattern(state, text);

            return Number(negate ? matched : !matched);
          });
        }

        const order = strings.get(op);

        if (!order) throw new SyntaxError("unsupported operator: " + op);

        const right = scalar(node.right);

        return Effect.fnUntraced(function* (state) {
          const a = yield* left(state);
          const b = yield* right(state);

          return Number(!order(a, b));
        });
      }
    }

    throw new SyntaxError("unsupported test expression: " + (type satisfies never));
  };

  return condition;
};
