import { resolve } from "node:path/posix";

import { FileSystemEnv } from "@trajs/env";
import { Effect } from "effect";
import type { TestExpression } from "unbash";

import type { Expand } from "#/internal/bash/expansion.ts";
import {
  defined,
  type Evaluation,
  unsupported,
  failure,
  type State,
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

const stat = (state: State, name: string) => {
  if (!name) return Effect.undefined;

  const path = resolve(state.directory, name);

  if (path === "/dev/null" || path === "/dev/stdin" || path === "/dev/stdout")
    return Effect.succeed({ type: "device", size: 0 });

  return FileSystemEnv.FileSystem.use((fs) => fs.stat(path)).pipe(
    Effect.catchTag("FileSystemError", () => Effect.undefined),
  );
};

const unary = Effect.fnUntraced(function* (state: State, operator: string, operand: string) {
  switch (operator) {
    case "-n":
      return Number(!operand);
    case "-z":
      return Number(!!operand);
    case "-v":
      return Number(!defined(state, operand));
  }

  if (!["-e", "-a", "-f", "-d", "-s"].includes(operator))
    return yield* unsupported("test operator: " + operator);

  const entry = yield* stat(state, operand);

  switch (operator) {
    case "-d":
      return Number(entry?.type !== "directory");
    case "-f":
      return Number(entry?.type !== "file");
    case "-s":
      return Number(!entry?.size);
    default:
      return Number(!entry);
  }
});

const binary = Effect.fnUntraced(function* (left: string, operator: string, right: string) {
  switch (operator) {
    case "=":
    case "==":
      return Number(left !== right);
    case "!=":
      return Number(left === right);
    case "<":
      return Number(left >= right);
    case ">":
      return Number(left <= right);
  }

  const compare = comparisons.get(operator);

  if (!compare) return yield* unsupported("test operator: " + operator);

  if (![left, right].every((text) => /^[+-]?\d+$/.test(text.trim())))
    return yield* failure("test: integer expression expected", 2);

  return Number(!compare(BigInt(left), BigInt(right)));
});

export const test = (state: State, args: ReadonlyArray<string>): Evaluation<never> => {
  if (!args.length) return Effect.succeed(1);

  if (args.length === 1) return Effect.succeed(Number(!args[0]));

  if (
    args.length === 3 &&
    (comparisons.has(args[1]) || ["=", "==", "!=", "<", ">"].includes(args[1]))
  )
    return binary(args[0], args[1], args[2]);

  if (args[0] === "!") return test(state, args.slice(1)).pipe(Effect.map(invert));

  if (args.length === 2) return unary(state, args[0], args[1]);

  return Effect.fail(unsupported("test expression"));
};

export const make = <R>({ scalar, matches, numeric }: Expand<R>) => {
  const condition = (state: State, node: TestExpression): Evaluation<R> =>
    Effect.gen(function* () {
      switch (node.type) {
        case "TestGroup":
          return yield* condition(state, node.expression);
        case "TestNot": {
          const status = yield* condition(state, node.operand);

          return node.negations.length % 2 === 0 ? status : invert(status);
        }

        case "TestLogical": {
          const expected = node.operator === "&&" ? 0 : 1;

          for (const operand of node.operands) {
            const status = yield* condition(state, operand);

            if (status !== expected) return status;
          }

          return expected;
        }

        case "TestUnary":
          return yield* unary(state, node.operator, yield* scalar(state, node.operand));
        case "TestBinary": {
          const left = yield* scalar(state, node.left);
          const op = node.operator;

          if (op === "=" || op === "==" || op === "!=") {
            const matched = yield* matches(state, left, node.right);

            return Number(op === "!=" ? matched : !matched);
          }

          const right = yield* scalar(state, node.right);

          const compare = comparisons.get(op);

          if (!compare) return yield* binary(left, op, right);

          const a = yield* numeric(state, left);
          const b = yield* numeric(state, right);

          return Number(!compare(a, b));
        }
      }
    });

  return condition;
};
