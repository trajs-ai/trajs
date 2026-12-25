import { resolve } from "node:path/posix";

import type { FileSystemError } from "@trajs/env";
import { Bytes, Context, Effect, Predicate, Sink, Stdio, Stream, type Types } from "effect";
import type { Redirection, RedirectOperator } from "unbash";

import type { Expand } from "#/internal/bash/expansion.ts";
import {
  type Evaluation,
  type Execution,
  failure,
  type State,
  unsupported,
} from "#/internal/bash/shell.ts";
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

const fileSink = (files: Storage, path: string) =>
  Sink.forEachArray((chunks: ReadonlyArray<string | Uint8Array>) => {
    const data = chunks.length === 1 ? bytes(chunks[0]) : Bytes.concat(chunks.map(bytes));

    return files.append(path, data).pipe(Effect.mapError(fileError));
  });

type IO = Types.Mutable<Stdio.Stdio> & { output: string | undefined };

type Open<R> = (state: State<R>, io: IO, files: Storage) => Evaluation<R, void | number>;

type OpenFile<R> = (state: State<R>, io: IO, files: Storage, target: string) => Evaluation<R, void>;

const input = Effect.fnUntraced(function* <R>(
  state: State<R>,
  io: IO,
  files: Storage,
  target: string,
) {
  const path = resolve(state.directory, target);

  if (path === "/dev/stdin") return;

  if (path === "/dev/null") io.stdin = Stream.empty;
  else {
    yield* files.metadata(path);
    io.stdin = files.fs.read(path).pipe(Stream.mapError(fileError));
  }
});

const streams = new Map<string, "stdout" | "stderr">([
  ["1", "stdout"],
  ["2", "stderr"],
]);

const modes = {
  ">": { append: false, both: false },
  ">|": { append: false, both: false },
  ">>": { append: true, both: false },
  "&>": { append: false, both: true },
  "&>>": { append: true, both: true },
};

const file = <R>(op: RedirectOperator, fd: number, target?: string): OpenFile<R> => {
  if (op === "<>" || op === "<&") throw new SyntaxError("unsupported redirection: " + op);

  if (op === "<") {
    if (fd !== 0) throw new SyntaxError("unsupported descriptor: " + fd + " for <");

    return input;
  }

  const stream = streams.get(String(fd));

  if (!stream) throw new SyntaxError("unsupported descriptor: " + fd + " for " + op);

  if (op === ">&") {
    const fixed = target === undefined ? undefined : streams.get(target);

    if (target !== undefined && !fixed)
      throw new SyntaxError("unsupported redirection: >&" + target);

    return Effect.fnUntraced(function* (_, io, _files, name) {
      const source = fixed ?? streams.get(name);

      if (!source) return yield* unsupported("redirection: >&" + name);

      const sink = io[source]({ endOnDone: false });

      if (stream === "stdout" && source === "stderr") io.output = undefined;

      io[stream] = () => sink;
    });
  }

  if (!Object.hasOwn(modes, op)) throw new SyntaxError("unsupported redirection: " + op);

  const { append, both } = modes[op];

  return Effect.fnUntraced(function* (state, io, files, name) {
    const path = resolve(state.directory, name);
    let sink: ReturnType<Stdio.Stdio["stdout"]>;

    if (path === "/dev/null") sink = Sink.drain;
    else if (path === "/dev/stdout") sink = io.stdout({ endOnDone: false });
    else {
      if (append) yield* files.append(path, new Uint8Array());
      else yield* files.fs.write(path, new Uint8Array());

      sink = fileSink(files, path);
    }

    io[stream] = () => sink;

    if (stream === "stdout" && path !== "/dev/stdout")
      io.output = path === "/dev/null" ? undefined : path;

    if (both) io.stderr = () => sink;
  });
};

const descriptor = (node: Redirection) => {
  const fd = node.descriptor;

  if (!fd) return node.type === "Redirect" && node.operator !== "<" ? 1 : 0;

  const { type } = fd;

  if (type === "FileDescriptor") return fd.value;

  if (type === "FileDescriptorVariable")
    throw new SyntaxError("unsupported redirection: {" + fd.name + "}" + node.operator);

  throw new SyntaxError("unsupported descriptor: " + (type satisfies never));
};

const here = <R>(body: Execution<R, string>, format: (text: string) => string): Open<R> =>
  Effect.fnUntraced(function* (state, io) {
    const text = format(yield* body(state));

    io.stdin = Stream.make(bytes(text));
  });

const compile = <R>(expand: Expand<R>, node: Redirection): Open<R> => {
  const { type } = node;
  const fd = descriptor(node);

  if (type !== "Redirect" && fd !== 0) throw new SyntaxError("unsupported descriptor: " + fd);

  if (type === "HereDoc") {
    const { delimiter, closing, operator } = node;

    if (!delimiter || !closing) throw new SyntaxError("unterminated here-document");

    if (operator !== "<<" && operator !== "<<-")
      throw new SyntaxError("unsupported here-document: " + (operator satisfies never));

    return here(
      expand.scalar(node.body),
      operator === "<<-" ? (text) => text.replace(/^\t+/gm, "") : (text) => text,
    );
  }

  if (type === "HereString") {
    const { operator } = node;

    if (operator !== "<<<")
      throw new SyntaxError("unsupported here-string: " + (operator satisfies never));

    if (!node.target) throw new SyntaxError("missing here-string target");

    return here(expand.scalar(node.target), (text) => text + "\n");
  }

  if (type !== "Redirect")
    throw new SyntaxError("unsupported redirection: " + (type satisfies never));

  if (!node.target) throw new SyntaxError("missing redirection target: " + node.operator);

  const target = expand.target(node.target);

  if (Predicate.isString(target)) {
    const open = file<R>(node.operator, fd, target);

    return (state, io, files) => open(state, io, files, target);
  }

  const open = file<R>(node.operator, fd);

  return Effect.fnUntraced(function* (state, io, files) {
    const targets = (yield* target(state))[Symbol.iterator]();
    const first = targets.next();

    if (first.done || !targets.next().done) return yield* failure("ambiguous redirect");

    yield* open(state, io, files, first.value);
  });
};

export const redirect = <R>(
  expand: Expand<R>,
  redirects: ReadonlyArray<Redirection>,
  pipeStderr: boolean,
) => {
  const steps = redirects.map((node) => compile(expand, node));

  if (!steps.length && !pipeStderr) return (state: State<R>, run: Execution<R>) => run(state);

  return Effect.fnUntraced(function* (state: State<R>, run: Execution<R>) {
    const io = { ...(yield* Stdio.Stdio), output: yield* OutputFile };
    const files = yield* Storage;

    const open = Effect.gen(function* () {
      for (const step of steps) {
        const status = yield* step(state, io, files);

        if (status !== undefined) return status;
      }

      // Bash applies the implicit 2>&1 of |& after explicit redirects.
      if (pipeStderr) io.stderr = (options) => io.stdout(options);

      return yield* withInput(run(state)).pipe(Effect.provideService(OutputFile, io.output));
    });

    return yield* open.pipe(
      Effect.catchTag("FileSystemError", (error) => failure(error.message)),
      Effect.provideService(Stdio.Stdio, io),
    );
  });
};
