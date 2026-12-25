import { Effect, Predicate } from "effect";
import type {
  ArithmeticCommandExpansion,
  ArithmeticExpression,
  ArithmeticWord,
  Word,
} from "unbash";

import {
  EvaluationError,
  type Execution,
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

const binary = new Map<string, (a: bigint, b: bigint) => bigint | EvaluationError>([
  [",", (_, b) => b],
  ["+", (a, b) => a + b],
  ["-", (a, b) => a - b],
  ["*", (a, b) => a * b],
  ["/", (a, b) => (b ? a / b : invalid("division by 0"))],
  ["%", (a, b) => (b ? a % b : invalid("division by 0"))],
  ["**", (a, b) => (b < 0n ? invalid("SyntaxError: negative exponent") : power(a, b))],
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

const compoundAssignments = new Set(["+=", "-=", "*=", "/=", "%=", "<<=", ">>=", "&=", "|=", "^="]);

const unary = new Map<string, (n: bigint) => bigint>([
  ["!", (n) => BigInt(!n)],
  ["~", (n) => ~n],
  ["+", (n) => n],
  ["-", (n) => integer(-n)],
]);

const assignment = (node: ArithmeticExpression) => {
  if (node.type !== "ArithmeticWord" || node.parts || !/^[a-zA-Z_]\w*$/.test(node.value))
    throw new SyntaxError("arithmetic variable expected");

  const name = node.value;

  return <R>(state: State<R>, n: bigint) => {
    state.variables.set(name, String(n));

    return n;
  };
};

const reference = /^(?:[a-zA-Z_]\w*|\$\w+)$/;

const literal = (text: string) => {
  if (!text) return 0n;

  const body = text.replace(/^[+-]/, "");

  if (!/^(?:0[0-7]*|[1-9]\d*|0[xX][\da-fA-F]+)$/.test(body))
    throw new SyntaxError("unsupported non-integer arithmetic operand: " + text);

  const n = BigInt(/^0\d/.test(body) ? "0o" + body : body);

  return integer(text.startsWith("-") ? -n : n);
};

const evaluate = <R>(state: State<R>, operand: string | bigint) => {
  if (Predicate.isBigInt(operand)) return Effect.succeed(operand);

  return Effect.try({
    try: () => {
      const name = operand.trim();

      return literal(reference.test(name) ? value(state, name.replace(/^\$/, "")).trim() : name);
    },
    catch: () => unsupported("non-integer arithmetic operand: " + operand),
  });
};

export const make = <R>(
  scalar: (word: ArithmeticWord | Word) => string | Execution<R, string>,
  substitute: (node: ArithmeticCommandExpansion) => Execution<R, string>,
) => {
  const expand = (word: ArithmeticWord | Word): Execution<R, string | bigint> => {
    if (word.type === "ArithmeticWord") {
      if (!word.value) throw new SyntaxError("arithmetic operand expected");

      if (word.parts?.some((part) => part.type === "Literal" && /\W/.test(part.value)))
        throw new SyntaxError("unsupported arithmetic operand: " + word.value);
    }

    const text = scalar(word);

    if (!Predicate.isString(text)) return text;

    const name = text.trim();
    const result = Effect.succeed(reference.test(name) ? name : literal(name));

    return () => result;
  };

  const numeric = (
    left: Word,
    right: Word,
    compare: (a: bigint, b: bigint) => boolean,
  ): Execution<R> => {
    const expandLeft = expand(left);
    const expandRight = expand(right);

    return Effect.fnUntraced(function* (state) {
      // Both words expand before arithmetic looks up either variable.
      const lhs = yield* expandLeft(state);
      const rhs = yield* expandRight(state);
      const a = yield* evaluate(state, lhs);
      const b = yield* evaluate(state, rhs);

      return Number(!compare(a, b));
    });
  };

  const arithmetic = (node: ArithmeticExpression | undefined): Execution<R, bigint> => {
    if (!node) return () => Effect.succeed(0n);

    const { type } = node;

    switch (type) {
      case "ArithmeticGroup":
        return arithmetic(node.expression);
      case "ArithmeticTernary": {
        const test = arithmetic(node.test);
        const yes = arithmetic(node.consequent);
        const no = arithmetic(node.alternate);

        return (state) => test(state).pipe(Effect.flatMap((n) => (n ? yes(state) : no(state))));
      }

      case "ArithmeticCommandExpansion":
      case "ArithmeticWord": {
        const run: Execution<R, string | bigint> =
          type === "ArithmeticWord" ? expand(node) : substitute(node);

        return (state) => run(state).pipe(Effect.flatMap((text) => evaluate(state, text)));
      }

      case "ArithmeticUnary": {
        const { operator, prefix } = node;
        const operand = arithmetic(node.operand);

        if (operator === "++" || operator === "--") {
          const assign = assignment(node.operand);
          const delta = operator === "++" ? 1n : -1n;

          return Effect.fnUntraced(function* (state) {
            const previous = yield* operand(state);
            const next = assign(state, integer(previous + delta));

            return prefix ? next : previous;
          });
        }

        const apply = unary.get(operator);

        if (!apply || !prefix)
          throw new SyntaxError("unsupported arithmetic operator: " + operator);

        return (state) => operand(state).pipe(Effect.map(apply));
      }

      case "ArithmeticBinary": {
        const op = node.operator;
        const right = arithmetic(node.right);

        if (op === "=") {
          const assign = assignment(node.left);

          return (state) => right(state).pipe(Effect.map((n) => assign(state, n)));
        }

        const left = arithmetic(node.left);

        if (op === "&&" || op === "||") {
          const short = op === "||";

          return Effect.fnUntraced(function* (state) {
            const a = yield* left(state);

            if (!!a === short) return BigInt(short);

            return BigInt((yield* right(state)) !== 0n);
          });
        }

        const compound = compoundAssignments.has(op);
        const apply = binary.get(compound ? op.slice(0, -1) : op);

        if (!apply) throw new SyntaxError("unsupported arithmetic operator: " + op);

        const assign = compound && assignment(node.left);

        return Effect.fnUntraced(function* (state) {
          const a = yield* left(state);
          const b = yield* right(state);
          const n = apply(a, b);

          if (!Predicate.isBigInt(n)) return yield* n;

          const result = integer(n);

          return assign ? assign(state, result) : result;
        });
      }
    }

    throw new SyntaxError("unsupported arithmetic expression: " + (type satisfies never));
  };

  return { arithmetic, numeric };
};
