import { Effect, Iterable, Predicate, Sink, Stdio } from "effect";
import type { ArithmeticWord, HereDocBody, ParsedScript, Word, WordPart } from "unbash";

import * as Arithmetic from "#/internal/bash/arithmetic.ts";
import { compile, fields, matches, type Piece } from "#/internal/bash/fields.ts";
import { parameterValue, select, subscript } from "#/internal/bash/parameter.ts";
import { OutputFile } from "#/internal/bash/redirection.ts";
import { child, type Evaluation, type State, unsupported } from "#/internal/bash/shell.ts";
import { bytes } from "#/internal/pipe.ts";

export type Expand<R> = ReturnType<typeof make<R>>;

export const make = <R>(execute: (state: State, script: ParsedScript) => Evaluation<R>) => {
  const substitute = (state: State, script: ParsedScript): Evaluation<R, string> =>
    Effect.gen(function* () {
      const io = yield* Stdio.Stdio;
      const decoder = new TextDecoder();
      let text = "";

      const stdout = Sink.forEach((chunk: string | Uint8Array) =>
        Effect.sync(() => {
          text += decoder.decode(bytes(chunk), { stream: true });
        }),
      );

      state.substitution = yield* execute(child(state), script).pipe(
        Effect.provideService(OutputFile, undefined),
        Effect.provideService(Stdio.Stdio, { ...io, stdout: () => stdout }),
      );

      return (text + decoder.decode()).replace(/\n+$/, "");
    });

  const pieces = (
    state: State,
    word: Word | ArithmeticWord | HereDocBody,
  ): Evaluation<R, Array<Piece>> =>
    Effect.gen(function* () {
      if (!word.parts)
        return [{ text: word.type === "HereDocBody" ? word.text : word.value, kind: "literal" }];

      const result: Array<Piece> = [];

      const visit = (
        parts: ReadonlyArray<WordPart>,
        quoted: boolean,
        operand: boolean,
      ): Evaluation<R, void> =>
        Effect.gen(function* () {
          for (const part of parts) {
            const kind = quoted ? "literal" : "split";

            switch (part.type) {
              case "DoubleQuoted":
              case "LocaleString":
                if (!part.parts.length) result.push({ text: "", kind: "literal" });
                yield* visit(part.parts, true, operand);
                break;
              case "SimpleExpansion":
              case "ParameterExpansion": {
                const selected =
                  part.type === "SimpleExpansion"
                    ? parameterValue(state, part.text.slice(1))
                    : select(
                        state,
                        part,
                        part.index && part.index.text !== "@" && part.index.text !== "*"
                          ? yield* index(state, part.index)
                          : undefined,
                      );

                const operation = part.type === "ParameterExpansion" ? part.operation : undefined;

                const pattern =
                  operation?.type === "Remove"
                    ? yield* compile(yield* pieces(state, operation.operand), operation.operator)
                    : undefined;

                const transform = (text: string) =>
                  pattern
                    ? text.replace(pattern, operation?.operator.startsWith("%") ? "$1" : "")
                    : text;

                if (Predicate.isString(selected)) result.push({ text: transform(selected), kind });
                else if ("type" in selected) {
                  if (selected.parts) yield* visit(selected.parts, quoted, true);
                  else result.push({ text: selected.value, kind });
                } else {
                  for (const [i, text] of selected.entries())
                    result.push({ text: transform(text), kind, boundary: i > 0 });
                }

                break;
              }

              case "CommandExpansion":
                result.push({
                  text: part.script ? yield* substitute(state, part.script) : "",
                  kind,
                });
                break;
              case "ArithmeticExpansion": {
                const n = yield* arithmetic(state, part.expression).pipe(
                  Effect.tapErrorTag("EvaluationError", ({ status }) =>
                    Effect.sync(() => {
                      state.control = { kind: "exit", status };
                    }),
                  ),
                );

                result.push({ text: String(n), kind: "literal" });
                break;
              }

              case "Glob":
                result.push({ text: part.value, kind: quoted ? "literal" : "glob" });
                break;
              case "Literal":
                result.push({ text: part.value, kind: operand ? kind : "literal" });
                break;
              default:
                result.push({ text: "value" in part ? part.value : part.text, kind: "literal" });
            }
          }
        });

      yield* visit(word.parts, false, false);

      return result;
    });

  const scalar = (state: State, word: Word | ArithmeticWord | HereDocBody) =>
    pieces(state, word).pipe(
      Effect.map((parts) =>
        parts.map(({ boundary, text }) => (boundary ? " " + text : text)).join(""),
      ),
    );

  const { arithmetic, numeric } = Arithmetic.make<R>(scalar, substitute);

  const index = (state: State, word: Word): Evaluation<R, number> =>
    Effect.gen(function* () {
      const n = Number(yield* arithmetic(state, yield* subscript(word)));

      if (!Number.isSafeInteger(n) || n < 0) return yield* unsupported("array index: " + word.text);

      return n;
    });

  const expand = (state: State, word: Word): Evaluation<R, Iterable<string>> =>
    Effect.gen(function* () {
      if (!word.parts) return [word.value];

      if (word.parts.some((part) => part.type === "BraceExpansion")) {
        const match = /^\{(-?(?:0|[1-9]\d*))\.\.(-?(?:0|[1-9]\d*))\}$/.exec(word.text);

        if (!match) return yield* unsupported("brace expansion: " + word.text);

        const start = Number(match[1]);
        const end = Number(match[2]);
        const length = Math.abs(end - start) + 1;

        if (![start, end, length].every(Number.isSafeInteger))
          return yield* unsupported("range: " + word.text);

        return Iterable.makeBy((i) => String(start <= end ? start + i : start - i), { length });
      }

      return yield* fields(state, yield* pieces(state, word));
    });

  return {
    fields: expand,
    index,
    scalar,
    arithmetic,
    numeric,
    matches: (state: State, text: string, word: Word) =>
      pieces(state, word).pipe(Effect.flatMap((parts) => matches(text, parts))),
  };
};
