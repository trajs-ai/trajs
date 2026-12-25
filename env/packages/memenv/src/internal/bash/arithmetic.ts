import { Effect } from "effect";
import type { ArithmeticExpression, ArithmeticWord, ParsedScript } from "unbash";

import {
  type Evaluation,
  EvaluationError,
  type State,
  unsupported,
  value,
} from "#/internal/bash/shell.ts";

const invalid = (message: string) => new EvaluationError({ message, status: 1 });

const integer = (n: bigint) => BigInt.asIntN(64, n);

const power = (base: bigint, exponent: bigint) => {
  let result = 1n;

  for (let i = exponent; i > 0n; i >>= 1n) {
    if (i & 1n) result = integer(result * base);

    base = integer(base * base);
  }

  return result;
};

const binary = new Map<string, (a: bigint, b: bigint) => bigint>([
  [",", (_, b) => b],
  ["=", (_, b) => b],
  ["+", (a, b) => a + b],
  ["-", (a, b) => a - b],
  ["*", (a, b) => a * b],
  ["/", (a, b) => a / b],
  ["%", (a, b) => a % b],
  ["**", power],
  ["<<", (a, b) => a << (b & 63n)],
  [">>", (a, b) => a >> (b & 63n)],
  ["&", (a, b) => a & b],
  ["|", (a, b) => a | b],
  ["^", (a, b) => a ^ b],
  ["==", (a, b) => BigInt(a === b)],
  ["!=", (a, b) => BigInt(a !== b)],
  [">", (a, b) => BigInt(a > b)],
  [">=", (a, b) => BigInt(a >= b)],
  ["<", (a, b) => BigInt(a < b)],
  ["<=", (a, b) => BigInt(a <= b)],
]);

const assign = (state: State, node: ArithmeticExpression, result: bigint) => {
  if (node.type !== "ArithmeticWord" || !/^[a-zA-Z_]\w*$/.test(node.value))
    return Effect.fail(invalid("variable expected"));

  state.variables.set(node.value, String(result));

  return Effect.succeed(result);
};

export const make = <R>(
  scalar: (state: State, word: ArithmeticWord) => Evaluation<R, string>,
  substitute: (state: State, script: ParsedScript) => Evaluation<R, string>,
) => {
  const numeric = (state: State, operand: string) =>
    Effect.try({
      try: () => {
        const name = operand.trim();

        const text = /^(?:[a-zA-Z_]\w*|\$\w+)$/.test(name)
          ? value(state, name.replace(/^\$/, "")).trim()
          : name;

        if (!text) return 0n;

        const body = text.replace(/^[+-]/, "");

        if (!/^(?:\d+|0[xX][\da-fA-F]+)$/.test(body)) throw new SyntaxError();

        const n = BigInt(/^0\d/.test(body) ? "0o" + body : body);

        return integer(text.startsWith("-") ? -n : n);
      },
      catch: () => unsupported("non-integer arithmetic operand: " + operand),
    });

  const arithmetic = (
    state: State,
    node: ArithmeticExpression | undefined,
  ): Evaluation<R, bigint> =>
    Effect.gen(function* () {
      if (!node) return 0n;

      switch (node.type) {
        case "ArithmeticGroup":
          return yield* arithmetic(state, node.expression);
        case "ArithmeticTernary": {
          const test = yield* arithmetic(state, node.test);

          return yield* arithmetic(state, test ? node.consequent : node.alternate);
        }

        case "ArithmeticCommandExpansion":
          return yield* numeric(state, node.script ? yield* substitute(state, node.script) : "");
        case "ArithmeticWord": {
          if (!node.value) return yield* invalid("operand expected");

          return yield* numeric(state, node.parts ? yield* scalar(state, node) : node.value);
        }

        case "ArithmeticUnary": {
          const operand = yield* arithmetic(state, node.operand);

          switch (node.operator) {
            case "!":
              return BigInt(!operand);
            case "~":
              return ~operand;
            case "+":
              return operand;
            case "-":
              return integer(-operand);
            case "++":
            case "--": {
              const next = integer(operand + (node.operator === "++" ? 1n : -1n));

              yield* assign(state, node.operand, next);

              return node.prefix ? next : operand;
            }

            default:
              return yield* invalid("invalid operator: " + node.operator);
          }
        }

        case "ArithmeticBinary": {
          const op = node.operator;
          const left = op === "=" ? 0n : yield* arithmetic(state, node.left);

          if (op === "&&" && !left) return 0n;

          if (op === "||" && left) return 1n;

          const right = yield* arithmetic(state, node.right);

          if (op === "&&" || op === "||") return BigInt(right !== 0n);

          const assignment = op.endsWith("=") && !binary.has(op);
          const operator = assignment ? op.slice(0, -1) : op;
          const apply = binary.get(operator);

          if (!apply) return yield* invalid("invalid operator: " + operator);

          if (operator === "**" && right < 0n)
            return yield* invalid("SyntaxError: negative exponent");

          if ((operator === "/" || operator === "%") && !right)
            return yield* invalid("division by 0");

          const result = integer(apply(left, right));

          return assignment || op === "=" ? yield* assign(state, node.left, result) : result;
        }
      }
    });

  return { arithmetic, numeric };
};
