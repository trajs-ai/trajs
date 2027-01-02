import { Duration, Effect, Predicate, Schema, SchemaGetter, Sink, Stream } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { ChildProcess } from "effect/process";

import { ExitStatus } from "#/ProcessTypes.ts";
import { RemoteChildProcessSpawnerError } from "#/remote/RemoteChildProcessSpawnerError.ts";

const ForceKillAfter = Schema.Duration.check(
  Schema.makeFilter((duration) => Duration.isFinite(duration) && !Duration.isNegative(duration)),
);

export const KillOptions = Schema.Struct({
  killSignal: Schema.optional(ExitStatus.cases.Signaled.fields.signal),
  forceKillAfter: Schema.optional(ForceKillAfter),
});

// A bare string must stay distinguishable from a redacted word on the wire.
const Word = Schema.Union([
  Schema.String,
  Schema.Struct({ redacted: Schema.String }).pipe(
    Schema.decodeTo(Schema.RedactedFromValue(Schema.String), {
      decode: SchemaGetter.transform(({ redacted }) => redacted),
      encode: SchemaGetter.transform((redacted) => ({ redacted })),
    }),
  ),
]);

const Stdio = Schema.Literals(["pipe", "ignore", "overlapped"]);

const Encoding = Schema.Literals([
  "ascii",
  "utf8",
  "utf-8",
  "utf16le",
  "utf-16le",
  "ucs2",
  "ucs-2",
  "base64",
  "base64url",
  "latin1",
  "binary",
  "hex",
]) satisfies Schema.Codec<ChildProcess.Encoding>;

const Stdin = Schema.Struct({
  stream: Stdio,
  encoding: Schema.optional(Encoding),
  endOnDone: Schema.optional(Schema.Boolean),
});

type Stdin = typeof Stdin.Type;

const Fd = Schema.TemplateLiteral(["fd", Schema.Finite]).check(
  Schema.makeFilter((name) => {
    const fd = ChildProcess.parseFdName(name);

    return fd !== undefined && fd <= 65535 && name === ChildProcess.fdName(fd);
  }),
);

// SchemaBinary needs a single string layout for each pipe endpoint.
const isFrom = Schema.Union([Schema.Literals(["stdout", "stderr", "all"]), Fd]).pipe(Schema.is);

const isTo = Schema.Union([Schema.Literal("stdin"), Fd]).pipe(Schema.is);

const From = Schema.String.pipe(Schema.refine(isFrom));

const To = Schema.String.pipe(Schema.refine(isTo));

const isOutput = Schema.Union([Schema.Literals(["stdout", "stderr"]), Fd]).pipe(Schema.is);

const Output = Schema.String.pipe(Schema.refine(isOutput));

type Output = typeof Output.Type;

export type OutputMode = "exitCode" | "stdout" | "all";

export const outputFd = (name: Output) => {
  if (name === "stdout") return 1;

  if (name === "stderr") return 2;

  return Number(name.slice(2));
};

const AdditionalFd = Schema.Struct({ type: Schema.Literals(["input", "output", "duplex"]) });

type AdditionalFd = typeof AdditionalFd.Type;

const AdditionalFds = Schema.Record(Schema.String, AdditionalFd).check(Schema.isPropertyNames(Fd));

const CommandOptions = Schema.Struct({
  ...KillOptions.fields,
  cwd: Schema.optional(Schema.String),
  env: Schema.optional(Schema.Record(Schema.String, Schema.UndefinedOr(Word))),
  extendEnv: Schema.optional(Schema.Boolean),
  shell: Schema.optional(Schema.Union([Schema.Boolean, Schema.String])),
  detached: Schema.optional(Schema.Boolean),
  windowsHide: Schema.optional(Schema.Boolean),
  stdin: Schema.optional(Stdin),
  stdout: Schema.optional(Stdio),
  stderr: Schema.optional(Stdio),
  additionalFds: Schema.optional(AdditionalFds),
});

const StandardCommand = Schema.Struct({
  command: Schema.NonEmptyString,
  args: Schema.Array(Word),
  options: CommandOptions,
});

type StandardCommand = typeof StandardCommand.Type;

const Pipe = Schema.Struct({
  from: Schema.optional(From),
  to: Schema.optional(To),
  command: StandardCommand,
});

type Pipe = typeof Pipe.Type;

export const Request = Schema.Struct({
  command: StandardCommand,
  pipes: Schema.Array(Pipe),
  drain: Schema.optional(Schema.Array(Output)),
  untilExit: Schema.optional(Schema.Boolean),
});

export type Request = typeof Request.Type;

type Source = Stream.Stream<Uint8Array, PlatformError>;

type Destination = Sink.Sink<Uint8Array, Uint8Array, never, PlatformError>;

interface Endpoints {
  readonly inputs: Map<number, Source>;
  readonly outputs: Map<number, Destination>;
}

export interface Command {
  readonly request: Request;
  readonly inputs: ReadonlyMap<number, Source>;
  readonly outputs: ReadonlyMap<number, Destination>;
  readonly drainSinks: ReadonlyArray<number>;
}

const invalid = (description: string) =>
  RemoteChildProcessSpawnerError.badArgument("ChildProcess", "spawn", description);

const isRequest = Schema.is(Request);

export const killOptions = (
  { killSignal, forceKillAfter }: ChildProcess.KillOptions,
  method: "spawn" | "kill" = "kill",
) =>
  Effect.try({
    try: () =>
      KillOptions.make({
        killSignal,
        forceKillAfter:
          forceKillAfter === undefined ? undefined : Duration.fromInputUnsafe(forceKillAfter),
      }),
    catch: () =>
      RemoteChildProcessSpawnerError.badArgument("ChildProcess", method, "Invalid kill options"),
  });

const normalizeInput = Effect.fnUntraced(function* (
  stdin: ChildProcess.CommandInput | ChildProcess.StdinConfig | undefined,
  inputs?: Map<number, Source>,
): Effect.fn.Return<Stdin, RemoteChildProcessSpawnerError> {
  const input =
    Predicate.isObjectKeyword(stdin) && !Stream.isStream(stdin)
      ? stdin
      : { stream: stdin ?? "pipe" };

  const { stream } = input;

  if (Predicate.isNumber(stream) || stream === "inherit") {
    return yield* invalid("Cannot inherit stdin");
  }

  if (!Stream.isStream(stream)) return { ...input, stream };

  if (!inputs) return yield* invalid("Local stdin requires the first pipeline stage");

  inputs.set(0, stream);

  return { ...input, stream: "pipe" };
});

const normalizeOutput = Effect.fnUntraced(function* (
  fd: number,
  option: ChildProcess.CommandOutput | ChildProcess.StdoutConfig | undefined,
  outputs?: Map<number, Destination>,
) {
  const stream = Predicate.isObjectKeyword(option) && !Sink.isSink(option) ? option.stream : option;

  if (Predicate.isNumber(stream) || stream === "inherit") {
    return yield* invalid("Cannot inherit an output descriptor");
  }

  if (!Sink.isSink(stream)) return stream;

  if (!outputs) return yield* invalid("Local output sinks require the last pipeline stage");

  outputs.set(fd, stream);

  return "pipe" as const;
});

const normalizeFds = Effect.fnUntraced(function* (
  fds: Record<string, ChildProcess.AdditionalFdConfig>,
  endpoints: Endpoints | undefined,
  target?: ChildProcess.PipeToOption,
) {
  const descriptors: Record<string, AdditionalFd> = {};

  for (const [name, config] of Object.entries(fds)) {
    const fd = ChildProcess.parseFdName(name);

    if (fd === undefined || Predicate.isNumber(config)) {
      return yield* invalid("Invalid or inherited file descriptor");
    }

    descriptors[name] = { type: config.type };

    const source = "stream" in config && config.stream;
    const sink = "sink" in config && config.sink;

    if (!source && !sink) continue;

    if (!endpoints) {
      return yield* invalid("Local FD streams and sinks require the last pipeline stage");
    }

    if (source && name !== target) endpoints.inputs.set(fd, source);

    if (sink) endpoints.outputs.set(fd, sink);
  }

  return descriptors;
});

export const normalize = Effect.fnUntraced(function* (
  command: ChildProcess.Command,
  mode?: OutputMode,
): Effect.fn.Return<Command, RemoteChildProcessSpawnerError> {
  const inputs = new Map<number, Source>();
  const outputs = new Map<number, Destination>();
  const pipes: Array<Pipe> = [];

  const visit = Effect.fnUntraced(function* (
    current: ChildProcess.Command,
    last: boolean,
    pipe?: ChildProcess.PipeOptions,
  ): Effect.fn.Return<StandardCommand, RemoteChildProcessSpawnerError> {
    if (ChildProcess.isPipedCommand(current)) {
      const head = yield* visit(current.left, false, pipe);

      yield* visit(current.right, last, current.options);

      return head;
    }

    const { stdin, stdout, stderr, additionalFds, ...options } = current.options;

    const endpoints = last ? { inputs, outputs } : undefined;
    const { forceKillAfter } = yield* killOptions(options, "spawn");

    const stage: StandardCommand = {
      command: current.command,
      args: current.args,
      options: {
        ...options,
        forceKillAfter,
        stdin: yield* normalizeInput(stdin, pipe ? undefined : inputs),
        stdout: yield* normalizeOutput(1, stdout, endpoints?.outputs),
        stderr: yield* normalizeOutput(2, stderr, endpoints?.outputs),
        additionalFds: additionalFds && (yield* normalizeFds(additionalFds, endpoints, pipe?.to)),
      },
    };

    if (pipe) pipes.push({ ...pipe, command: stage });

    return stage;
  });

  const head = yield* visit(command, true);
  const remote: Array<Output> = [];
  const drainSinks: Array<number> = [];

  const discard = (name: Output) => {
    const fd = outputFd(name);

    if (outputs.has(fd)) drainSinks.push(fd);
    else remote.push(name);
  };

  if (mode) {
    if (mode === "exitCode") discard("stdout");

    if (mode !== "all") discard("stderr");

    const { additionalFds } = (pipes.at(-1)?.command ?? head).options;

    for (const [name, config] of Object.entries(additionalFds ?? {})) {
      if (config.type !== "input" && isOutput(name)) discard(name);
    }
  }

  const request = {
    command: head,
    pipes,
    drain: mode && remote,
    untilExit: mode === "exitCode" && drainSinks.length > 0,
  };

  if (!isRequest(request)) return yield* invalid("Invalid remote command");

  return { request, inputs, outputs, drainSinks };
});

export const last = ({ command, pipes }: Request) => pipes.at(-1)?.command ?? command;

export const toCommand = ({ command, pipes }: Request, forceKillAfter: Duration.Duration) => {
  const make = ({ command, args, options }: StandardCommand, first: boolean) =>
    ChildProcess.make(command, args, {
      ...options,
      forceKillAfter: options.forceKillAfter ?? forceKillAfter,
      // The client already applies `endOnDone` when deciding whether to send EOF.
      stdin: first && options.stdin ? { ...options.stdin, endOnDone: true } : options.stdin,
    });

  let result: ChildProcess.Command = make(command, true);

  for (const { command: next, from, to } of pipes) {
    result = result.pipe(ChildProcess.pipeTo(make(next, false), { from, to }));
  }

  return result;
};
