import { matchesGlob, resolve } from "node:path/posix";

import { FileSystemEnv } from "@trajs/env";
import { Effect, Predicate, Sink, Stdio } from "effect";
import type { ParsedScript, Word, WordPart } from "unbash";

import { parameter } from "#/internal/bash/parameter.ts";
import { child, type Execution, type State, value } from "#/internal/bash/shell.ts";
import { bytes } from "#/internal/pipe.ts";

const glob = Effect.fnUntraced(function* (directory: string, pattern: string) {
  const fs = yield* FileSystemEnv.FileSystem;
  const parts = pattern.split("/");
  let paths = [pattern.startsWith("/") ? "/" : ""];

  for (const part of parts) {
    if (!part) continue;

    const next: Array<string> = [];

    for (const path of paths) {
      const prefix = path && path !== "/" ? path + "/" : path;

      if (part === "." || part === "..") {
        next.push(prefix + part);
        continue;
      }

      const children = yield* fs.readDirectory(resolve(directory, path)).pipe(
        Effect.catchReasons("FileSystemError", {
          FileSystemNotFound: () => Effect.succeed([]),
          FileSystemTypeMismatch: () => Effect.succeed([]),
        }),
      );

      for (const { name } of children) {
        if (matchesGlob(name, part)) next.push(prefix + name);
      }
    }

    paths = next;
  }

  return paths;
});

export type Expand<R> = (
  state: State,
  word: Word,
  assignment?: boolean,
) => Execution<R, Array<string>>;

export const make = <R>(
  execute: (state: State, script: ParsedScript) => Execution<R>,
): Expand<R> => {
  const substitute = (state: State, script: ParsedScript): Execution<R, string> =>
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
        Effect.provideService(Stdio.Stdio, { ...io, stdout: () => stdout }),
      );

      return (text + decoder.decode()).replace(/\n+$/, "");
    });

  const evaluate = (state: State, part: WordPart): Execution<R, string> => {
    switch (part.type) {
      case "SimpleExpansion":
        return Effect.succeed(value(state, part.text.slice(1)));
      case "ParameterExpansion": {
        const selected = parameter(part)(state);

        return Predicate.isString(selected)
          ? Effect.succeed(selected)
          : expand(state, selected, true).pipe(Effect.map((fields) => fields.join("")));
      }

      case "CommandExpansion":
        return part.script ? substitute(state, part.script) : Effect.succeed("");
      case "DoubleQuoted":
      case "LocaleString":
        return Effect.forEach(part.parts, (piece) => evaluate(state, piece)).pipe(
          Effect.map((parts) => parts.join("")),
        );
      default:
        return Effect.succeed("value" in part ? part.value : part.text);
    }
  };

  const expand = (state: State, word: Word, assignment = false): Execution<R, Array<string>> =>
    Effect.gen(function* () {
      if (!word.parts) return [word.value];

      const fields: Array<string> = [];
      let field: string | undefined;
      let pattern = "";
      let wildcard = false;

      const finish = Effect.fnUntraced(function* () {
        if (field === undefined) return;

        const paths = wildcard && !assignment ? yield* glob(state.directory, pattern) : [];

        if (paths.length) {
          for (const path of paths) fields.push(path);
        } else fields.push(field);

        field = undefined;
        pattern = "";
        wildcard = false;
      });

      for (const part of word.parts) {
        const text = yield* evaluate(state, part);

        const split =
          !assignment &&
          (part.type === "SimpleExpansion" ||
            part.type === "ParameterExpansion" ||
            part.type === "CommandExpansion");

        if (split && !text) continue;

        for (const piece of split ? text.split(/([ \t\n]+)/) : [text]) {
          if (split && !piece) continue;

          if (split && /^[ \t\n]/.test(piece)) {
            yield* finish();
            continue;
          }

          field = (field ?? "") + piece;

          if (split || part.type === "Glob") {
            pattern += piece;
            wildcard ||= /[*?[]/.test(piece);
          } else {
            pattern += piece.replace(/[?*[]/g, "[$&]");
          }
        }
      }

      yield* finish();

      return fields;
    });

  return expand;
};
