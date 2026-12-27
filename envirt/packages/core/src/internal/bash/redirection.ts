import { resolve } from "node:path/posix";

import { FileHandleEnv, FileSystemEnv, FileSystemError } from "@trajs/env";
import { Bytes, Effect, Predicate, Sink, Stdio, Stream, type Types } from "effect";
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

const fileError = (cause: FileSystemError) =>
  ioError(
    "redirect",
    Predicate.isTagged(cause.reason, "FileSystemNotFound") ? "NotFound" : "Unknown",
    cause.message,
    cause,
  );

const fileSink = (handle: FileHandleEnv.File) =>
  Sink.forEachArray((chunks: ReadonlyArray<string | Uint8Array>) => {
    const data = chunks.length === 1 ? bytes(chunks[0]) : Bytes.concat(chunks.map(bytes));

    return handle.write(data).pipe(Effect.mapError(fileError));
  });

type IO = Types.Mutable<Stdio.Stdio>;

type Open = (state: State, io: IO) => Evaluation<void | number>;

type OpenFile = (state: State, io: IO, target: string) => Evaluation<void>;

const input = Effect.fnUntraced(function* (state: State, io: IO, target: string) {
  const path = resolve(state.shell.directory, target);

  if (path === "/dev/stdin") return;

  if (path === "/dev/null") io.stdin = Stream.empty;
  else {
    const fs = yield* FileSystemEnv.FileSystemEnv;
    const info = yield* fs.stat(path);

    if (info.type !== "file") return yield* FileSystemError.typeMismatch(path, "file");

    io.stdin = fs.read(path).pipe(Stream.mapError(fileError));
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

const file = (op: RedirectOperator, fd: number, target?: string): OpenFile => {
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

    return Effect.fnUntraced(function* (_, io, name) {
      const source = fixed ?? streams.get(name);

      if (!source) return yield* unsupported("redirection: >&" + name);

      const sink = io[source]({ endOnDone: false });

      io[stream] = () => sink;
    });
  }

  if (!Object.hasOwn(modes, op)) throw new SyntaxError("unsupported redirection: " + op);

  const { append, both } = modes[op];

  return Effect.fnUntraced(function* (state, io, name) {
    const path = resolve(state.shell.directory, name);
    let sink: ReturnType<Stdio.Stdio["stdout"]>;

    if (path === "/dev/null") sink = Sink.drain;
    else if (path === "/dev/stdout") sink = io.stdout({ endOnDone: false });
    else {
      const handles = yield* FileHandleEnv.FileHandleEnv;
      const handle = yield* handles.open(path, { access: append ? "append" : "write" });

      sink = fileSink(handle);
    }

    io[stream] = () => sink;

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

const here = (body: Execution<string>, format: (text: string) => string): Open =>
  Effect.fnUntraced(function* (state, io) {
    const text = format(yield* body(state));

    io.stdin = Stream.make(bytes(text));
  });

const compile = (expand: Expand, node: Redirection): Open => {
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
    const open = file(node.operator, fd, target);

    return (state, io) => open(state, io, target);
  }

  const open = file(node.operator, fd);

  return Effect.fnUntraced(function* (state, io) {
    const targets = (yield* target(state))[Symbol.iterator]();
    const first = targets.next();

    if (first.done || !targets.next().done) return yield* failure("ambiguous redirect");

    yield* open(state, io, first.value);
  });
};

export const redirect = (
  expand: Expand,
  redirects: ReadonlyArray<Redirection>,
  pipeStderr: boolean,
) => {
  const steps = redirects.map((node) => compile(expand, node));

  if (!steps.length && !pipeStderr) return (state: State, run: Execution) => run(state);

  return Effect.fnUntraced(function* (state: State, run: Execution) {
    const io = { ...(yield* Stdio.Stdio) };

    const open = Effect.gen(function* () {
      for (const step of steps) {
        const status = yield* step(state, io);

        if (status !== undefined) return status;
      }

      // Bash applies the implicit 2>&1 of |& after explicit redirects.
      if (pipeStderr) io.stderr = (options) => io.stdout(options);

      return yield* withInput(run(state));
    });

    return yield* open.pipe(
      Effect.catchTags({
        FileSystemError: (error) => failure(error.message),
        PlatformError: (error) =>
          error.reason.method === "redirect" && error.cause instanceof FileSystemError
            ? failure(error.cause.message)
            : Effect.fail(error),
      }),
      Effect.provideService(Stdio.Stdio, io),
      Effect.scoped,
    );
  });
};
