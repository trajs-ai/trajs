import { matchesGlob, resolve } from "node:path/posix";

import { FileSystemEnv } from "@trajs/env";
import { Effect, RegExp as Regex } from "effect";
import type { ParameterRemoveOperation } from "unbash";

import { type State, unsupported } from "#/internal/bash/shell.ts";

export interface Piece {
  readonly text: string;
  readonly kind: "literal" | "glob" | "split";
  readonly boundary?: boolean;
}

const glob = Effect.fnUntraced(function* (directory: string, pattern: string) {
  const fs = yield* FileSystemEnv.FileSystemEnv;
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

  return paths.sort();
});

export const fields = Effect.fnUntraced(function* (state: State, pieces: ReadonlyArray<Piece>) {
  const result: Array<string> = [];
  const ifs = state.shell.variables.get("IFS") ?? " \t\n";
  let field: string | undefined;
  let pattern = "";
  let wildcard = false;

  const finish = Effect.fnUntraced(function* () {
    if (field === undefined) return;

    const paths = wildcard ? yield* glob(state.shell.directory, pattern) : [];

    if (paths.length) {
      for (const path of paths) result.push(path);
    } else result.push(field);

    field = undefined;
    pattern = "";
    wildcard = false;
  });

  for (const { text, kind, boundary } of pieces) {
    if (boundary) yield* finish();

    if (kind === "split" && ifs && ifs !== " \t\n") return yield* unsupported("custom IFS");

    const split = kind === "split" && !!ifs;

    for (const part of split ? text.split(/([ \t\n]+)/) : [text]) {
      if (kind === "split" && !part) continue;

      if (split && /^[ \t\n]/.test(part)) {
        yield* finish();
        continue;
      }

      field = (field ?? "") + part;

      if (kind === "literal") pattern += part.replace(/[?*[]/g, "[$&]");
      else {
        pattern += part;
        wildcard ||= /[*?[]/.test(part);
      }
    }
  }

  yield* finish();

  return result;
});

export const compile = (
  pieces: ReadonlyArray<Piece>,
  operator?: ParameterRemoveOperation["operator"],
) => {
  const pattern = pieces
    .map(
      ({ text, kind, boundary }) =>
        (boundary ? " " : "") + (kind === "literal" ? text.replace(/[\\*?[]/g, "\\$&") : text),
    )
    .join("");

  const source = pattern.replace(/\\.|\\$|\*+|\?|\[!?[^\]]+\]|./gsu, (token) => {
    if (token.startsWith("*")) return operator === "#" ? ".*?" : ".*";

    if (token === "?") return ".";

    if (token.startsWith("[") && token.length > 1) {
      if (!/^\[!?[\w .-]+\]$/.test(token)) throw new SyntaxError("unsupported pattern: " + token);

      return token.replace(/^\[!/, "[^");
    }

    return Regex.escape(token.startsWith("\\") && token.length > 1 ? token.slice(1) : token);
  });

  switch (operator) {
    case "#":
    case "##":
      return new RegExp("^(?:" + source + ")", "su");
    case "%":
    case "%%":
      return new RegExp((operator === "%" ? "^(.*)" : "^(.*?)") + "(?:" + source + ")$", "su");
    case undefined:
      return new RegExp("^(?:" + source + ")$", "su");
  }

  throw new SyntaxError("unsupported pattern operator: " + (operator satisfies never));
};
