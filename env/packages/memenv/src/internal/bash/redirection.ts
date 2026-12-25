import { resolve } from "node:path/posix";

import type { FileSystemError } from "@trajs/env";
import { Bytes, Context, Effect, Match, Predicate, Sink, Stdio, Stream } from "effect";
import type { Redirection, RedirectOperator } from "unbash";

import type { Expand } from "#/internal/bash/expansion.ts";
import { type Evaluation, failure, type State, unsupported } from "#/internal/bash/shell.ts";
import { bytes, ioError } from "#/internal/pipe.ts";
import { withInput } from "#/internal/stdin.ts";
import { Storage } from "#/internal/storage.ts";

export const OutputFile = Context.Reference<string | undefined>("@trajs/env-memenv/OutputFile", {
  defaultValue: () => undefined,
});

const fileError = (cause: FileSystemError) =>
  ioError(
    "redirect",
    Predicate.isTagged(cause.reason, "FileSystemNotFound") ? "NotFound" : "Unknown",
    cause.message,
    cause,
  );

const outputMode = Match.type<RedirectOperator>().pipe(
  Match.whenOr(">", ">|", "&>", (op) => ({ append: false, both: op === "&>" })),
  Match.whenOr(">>", "&>>", (op) => ({ append: true, both: op === "&>>" })),
  Match.whenOr("<", "<>", "<&", ">&", () => undefined),
  Match.exhaustive,
);

const fileSink = (files: Storage, path: string) =>
  Sink.forEachArray((chunks: ReadonlyArray<string | Uint8Array>) => {
    const data = chunks.length === 1 ? bytes(chunks[0]) : Bytes.concat(chunks.map(bytes));

    return files.append(path, data).pipe(Effect.mapError(fileError));
  });

export const redirect = <R>(
  expand: Expand<R>,
  state: State,
  redirects: ReadonlyArray<Redirection>,
  run: Evaluation<R>,
): Evaluation<R> => {
  if (redirects.length === 0) return run;

  return Effect.gen(function* () {
    const io = { ...(yield* Stdio.Stdio) };
    const files = yield* Storage;
    let output = yield* OutputFile;

    const open = Effect.gen(function* () {
      for (const redirect of redirects) {
        if (
          redirect.descriptor?.type === "FileDescriptorVariable" ||
          (redirect.type !== "Redirect" && redirect.descriptor?.value)
        )
          return yield* unsupported("redirection: " + redirect.operator);

        if (redirect.type === "HereDoc") {
          const text = yield* expand.scalar(state, redirect.body);

          io.stdin = Stream.make(
            bytes(redirect.operator === "<<-" ? text.replace(/^\t+/gm, "") : text),
          );
          continue;
        }

        if (!redirect.target) return yield* unsupported("redirection: " + redirect.operator);

        if (redirect.type === "HereString") {
          const text = yield* expand.scalar(state, redirect.target);

          io.stdin = Stream.make(bytes(text + "\n"));
          continue;
        }

        const targets = (yield* expand.fields(state, redirect.target))[Symbol.iterator]();
        const first = targets.next();

        if (first.done || !targets.next().done) return yield* failure("ambiguous redirect");

        const target = first.value;
        const path = resolve(state.directory, target);
        const op = redirect.operator;
        const fd = redirect.descriptor?.value ?? (op === "<" ? 0 : 1);

        if (op === "<" && fd === 0) {
          if (path === "/dev/stdin") continue;

          if (path === "/dev/null") io.stdin = Stream.empty;
          else {
            yield* files.metadata(path);
            io.stdin = files.fs.read(path).pipe(Stream.mapError(fileError));
          }

          continue;
        }

        if (fd !== 1 && fd !== 2) return yield* unsupported("descriptor: " + fd);

        const stream = fd === 1 ? "stdout" : "stderr";

        if (op === ">&" && (target === "1" || target === "2")) {
          const sink =
            target === "1" ? io.stdout({ endOnDone: false }) : io.stderr({ endOnDone: false });

          if (fd === 1 && target === "2") output = undefined;
          io[stream] = () => sink;
          continue;
        }

        const mode = outputMode(op);

        if (!mode) return yield* unsupported("redirection: " + op);

        let sink: ReturnType<Stdio.Stdio["stdout"]>;

        if (path === "/dev/null") sink = Sink.drain;
        else if (path === "/dev/stdout") sink = io.stdout({ endOnDone: false });
        else {
          if (mode.append) yield* files.append(path, new Uint8Array());
          else yield* files.fs.write(path, new Uint8Array());

          sink = fileSink(files, path);
        }

        io[stream] = () => sink;

        if (fd === 1 && path !== "/dev/stdout") output = path === "/dev/null" ? undefined : path;

        if (mode.both) io.stderr = () => sink;
      }

      return yield* withInput(run).pipe(Effect.provideService(OutputFile, output));
    });

    return yield* open.pipe(
      Effect.catchTag("FileSystemError", (error) => failure(error.message)),
      Effect.provideService(Stdio.Stdio, io),
    );
  });
};
