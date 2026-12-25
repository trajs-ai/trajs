import { Effect, Iterable, Predicate, Sink, Stdio } from "effect";
import type {
  ArithmeticCommandExpansion,
  ArithmeticWord,
  CommandExpansionPart,
  HereDocBody,
  ParameterRemoveOperation,
  ParsedScript,
  Word,
  WordPart,
} from "unbash";

import * as Arithmetic from "#/internal/bash/arithmetic.ts";
import { compile as compilePattern, fields, type Piece } from "#/internal/bash/fields.ts";
import { parameter, subscript } from "#/internal/bash/parameter.ts";
import { OutputFile } from "#/internal/bash/redirection.ts";
import { child, type Execution, type State, unsupported } from "#/internal/bash/shell.ts";
import { bytes } from "#/internal/pipe.ts";

export type Expand<R> = ReturnType<typeof make<R>>;

type Pieces<R> = ReadonlyArray<Piece> | Execution<R, ReadonlyArray<Piece>>;

type Input = Word | ArithmeticWord | HereDocBody;

interface Context {
  readonly quoted?: boolean;
  readonly operand?: boolean;
  readonly pattern?: boolean;
}

const constant = <A>(value: A) => {
  const result = Effect.succeed(value);

  return () => result;
};

const join = (parts: ReadonlyArray<Piece>) =>
  parts.map(({ boundary, text }) => (boundary ? " " + text : text)).join("");

const range = (text: string) => {
  const match = /^\{(-?(?:0|[1-9]\d*))\.\.(-?(?:0|[1-9]\d*))\}$/.exec(text);

  if (!match) throw new SyntaxError("unsupported brace expansion: " + text);

  const start = Number(match[1]);
  const end = Number(match[2]);
  const length = Math.abs(end - start) + 1;

  if (![start, end, length].every(Number.isSafeInteger))
    throw new SyntaxError("unsupported range: " + text);

  return Iterable.makeBy((i) => String(start <= end ? start + i : start - i), { length });
};

const isFileSubstitution = (script: ParsedScript) => {
  if (script.commands.length !== 1) return false;

  const { command } = script.commands[0];

  if (command.type !== "Command" || command.name || command.prefix.length !== 1) return false;

  const [redirect] = command.prefix;

  return redirect.type === "Redirect" && redirect.operator === "<";
};

export const make = <R>(compile: (script: ParsedScript) => Execution<R>) => {
  const substitute = ({
    script,
    text,
  }: CommandExpansionPart | ArithmeticCommandExpansion): Execution<R, string> => {
    if (!script || !(text.startsWith("$(") || text.startsWith("`")))
      throw new SyntaxError("unsupported command substitution: " + text);

    const run = compile(script);

    if (isFileSubstitution(script)) throw new SyntaxError("unsupported file substitution: " + text);

    return Effect.fnUntraced(function* (state) {
      const io = yield* Stdio.Stdio;
      const decoder = new TextDecoder();
      let output = "";

      const stdout = Sink.forEach((chunk: string | Uint8Array) =>
        Effect.sync(() => {
          output += decoder.decode(bytes(chunk), { stream: true });
        }),
      );

      state.substitution = yield* run(child(state)).pipe(
        Effect.provideService(OutputFile, undefined),
        Effect.provideService(Stdio.Stdio, { ...io, stdout: () => stdout }),
      );

      return (output + decoder.decode()).replace(/\n+$/, "");
    });
  };

  const piece = (part: WordPart, context: Context): Pieces<R> => {
    const { type } = part;
    const { quoted, operand } = context;
    const kind = quoted ? "literal" : "split";

    switch (type) {
      case "DoubleQuoted":
      case "LocaleString":
        return part.parts.length
          ? sequence(part.parts, { ...context, quoted: true })
          : [{ text: "", kind: "literal" }];
      case "SimpleExpansion":
      case "ParameterExpansion":
        return parameter<R>(
          part,
          kind,
          (word) => {
            const parts = pieces(word, { ...context, operand: true });

            return Predicate.isFunction(parts) ? parts : constant(parts);
          },
          index,
          pattern,
        );
      case "CommandExpansion": {
        const run = substitute(part);

        return (state) => run(state).pipe(Effect.map((text) => [{ text, kind }]));
      }

      case "ArithmeticExpansion": {
        const evaluate = arithmetic(part.expression);

        return (state) =>
          evaluate(state).pipe(
            Effect.tapErrorTag("EvaluationError", ({ status }) =>
              Effect.sync(() => {
                state.control = { kind: "exit", status };
              }),
            ),
            Effect.map((n) => [{ text: String(n), kind: "literal" }]),
          );
      }

      case "Glob": {
        const glob: Piece = { text: part.value, kind: quoted ? "literal" : "glob" };

        const { kind: globKind } = part;

        if (globKind === "star" || globKind === "question") return [glob];

        if (globKind !== "bracket")
          throw new SyntaxError("unsupported glob: " + (globKind satisfies never));

        const content = sequence(part.parts, { quoted: true });

        if (Predicate.isFunction(content))
          throw new SyntaxError("unsupported bracket expansion: " + part.text);

        if (context.pattern && !quoted) compilePattern([glob]);

        return [glob];
      }

      case "Literal":
        return [{ text: part.value, kind: operand ? kind : "literal" }];
      case "SingleQuoted":
      case "AnsiCQuoted":
        return [{ text: part.value, kind: "literal" }];
      case "BraceExpansion":
        if (part.parts) throw new SyntaxError("unsupported brace expansion: " + part.text);

        return [{ text: part.text, kind: "literal" }];
      case "ProcessSubstitution":
      case "ExtendedGlob":
        throw new SyntaxError("unsupported expansion: " + part.text);
    }

    throw new SyntaxError("unsupported word part: " + (type satisfies never));
  };

  const sequence = (parts: ReadonlyArray<WordPart>, context: Context): Pieces<R> => {
    const steps = parts.map((part) => piece(part, context));

    if (steps.length === 1) return steps[0];

    if (steps.every((step): step is ReadonlyArray<Piece> => !Predicate.isFunction(step)))
      return steps.flat();

    return Effect.fnUntraced(function* (state) {
      const result: Array<Piece> = [];

      for (const step of steps) {
        const values = Predicate.isFunction(step) ? yield* step(state) : step;

        for (const value of values) result.push(value);
      }

      return result;
    });
  };

  const pieces = (word: Input, context: Context = {}): Pieces<R> => {
    if (
      word.type === "Word" &&
      !context.quoted &&
      /^(?:[a-zA-Z_]\w*\+?=)?~[\w.+-]*(?=[:/]|$)/.test(word.text)
    )
      throw new SyntaxError("unsupported tilde expansion: " + word.text);

    if (word.parts) return sequence(word.parts, context);

    const text = word.type === "HereDocBody" ? word.text : word.value;

    return [{ text, kind: context.operand && !context.quoted ? "split" : "literal" }];
  };

  const text = (word: Input): string | Execution<R, string> => {
    const parts = pieces(word);

    return Predicate.isFunction(parts)
      ? (state) => parts(state).pipe(Effect.map(join))
      : join(parts);
  };

  const scalar = (word: Input): Execution<R, string> => {
    const run = text(word);

    return Predicate.isString(run) ? constant(run) : run;
  };

  const { arithmetic, numeric } = Arithmetic.make<R>(text, substitute);

  const index = (word: Word) => subscript<R>(word, arithmetic);

  const target = (word: Word): string | Execution<R, Iterable<string>> => {
    if (word.parts?.some((part) => part.type === "BraceExpansion"))
      return constant(range(word.text));

    const parts = pieces(word);

    if (Predicate.isFunction(parts))
      return (state) => parts(state).pipe(Effect.flatMap((values) => fields(state, values)));

    if (parts.every((part) => part.kind === "literal")) return join(parts);

    return (state) => fields(state, parts);
  };

  const expand = (word: Word): Execution<R, Iterable<string>> => {
    const run = target(word);

    return Predicate.isString(run) ? constant([run]) : run;
  };

  const pattern = (
    word: Word,
    operator?: ParameterRemoveOperation["operator"],
  ): Execution<R, RegExp> => {
    const parts = pieces(word, { pattern: true });

    if (!Predicate.isFunction(parts)) return constant(compilePattern(parts, operator));

    return (state) =>
      parts(state).pipe(
        Effect.flatMap((values) =>
          Effect.try({
            try: () => compilePattern(values, operator),
            catch: () => unsupported("pattern"),
          }),
        ),
      );
  };

  const matches = (word: Word) => {
    const regex = pattern(word);

    return (state: State<R>, text: string) => regex(state).pipe(Effect.map((re) => re.test(text)));
  };

  return { fields: expand, index, scalar, target, arithmetic, numeric, matches };
};
