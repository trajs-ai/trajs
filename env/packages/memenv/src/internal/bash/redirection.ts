import { resolve } from "node:path/posix";

import type { FileSystemError } from "@trajs/env";
import { Bytes, Effect, Match, PlatformError, Predicate, Sink, Stdio, Stream } from "effect";
import type { Redirection, RedirectOperator } from "unbash";

import type { Expand } from "#/internal/bash/expansion.ts";
import { type Execution, failure, type State } from "#/internal/bash/shell.ts";
import { bytes } from "#/internal/pipe.ts";
import { Storage } from "#/internal/storage.ts";

const fileError = (cause: FileSystemError) =>
  PlatformError.systemError({
    _tag: Predicate.isTagged(cause.reason, "FileSystemNotFound") ? "NotFound" : "Unknown",
    module: "bash",
    method: "redirect",
    description: cause.message,
    cause,
  });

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
  run: Execution<R>,
): Execution<R> =>
  Effect.gen(function* () {
    if (redirects.length === 0)
      return yield* run.pipe(Effect.catchTag("FileSystemError", (error) => failure(error.message)));

    const io = { ...(yield* Stdio.Stdio) };
    const files = yield* Storage;

    const open = Effect.gen(function* () {
      for (const redirect of redirects) {
        if (
          redirect.type !== "Redirect" ||
          !redirect.target ||
          redirect.descriptor?.type === "FileDescriptorVariable"
        ) {
          return yield* failure(`unsupported redirection: ${redirect.operator}`, 2);
        }

        const targets = yield* expand(state, redirect.target);

        if (targets.length !== 1) return yield* failure("ambiguous redirect");

        const target = targets[0];
        const path = resolve(state.directory, target);
        const op = redirect.operator;
        const fd = redirect.descriptor?.value ?? (op === "<" ? 0 : 1);

        if (op === "<" && fd === 0) {
          yield* files.metadata(path);
          io.stdin = files.fs.read(path).pipe(Stream.mapError(fileError));
          continue;
        }

        if (fd !== 1 && fd !== 2) return yield* failure(`unsupported descriptor: ${fd}`, 2);

        const stream = fd === 1 ? "stdout" : "stderr";

        if (op === ">&" && (target === "1" || target === "2")) {
          const sink =
            target === "1" ? io.stdout({ endOnDone: false }) : io.stderr({ endOnDone: false });

          io[stream] = () => sink;
          continue;
        }

        const mode = outputMode(op);

        if (!mode) return yield* failure(`unsupported redirection: ${op}`, 2);

        if (mode.append) yield* files.append(path, new Uint8Array());
        else yield* files.fs.write(path, new Uint8Array());

        const output = () => fileSink(files, path);

        io[stream] = output;

        if (mode.both) io.stderr = output;
      }

      return yield* run;
    });

    return yield* open.pipe(
      Effect.catchTag("FileSystemError", (error) => failure(error.message)),
      Effect.provideService(Stdio.Stdio, io),
    );
  });
