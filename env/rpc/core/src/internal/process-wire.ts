import { Duration, Effect, Formatter, Schema } from "effect";
import type { ChildProcess } from "effect/process";

export const Signal = Schema.Literals([
  "SIGABRT",
  "SIGALRM",
  "SIGBUS",
  "SIGCHLD",
  "SIGCONT",
  "SIGEMT",
  "SIGFPE",
  "SIGHUP",
  "SIGILL",
  "SIGINT",
  "SIGIO",
  "SIGIOT",
  "SIGKILL",
  "SIGPIPE",
  "SIGPOLL",
  "SIGPROF",
  "SIGPWR",
  "SIGQUIT",
  "SIGSEGV",
  "SIGSTKFLT",
  "SIGSTOP",
  "SIGSYS",
  "SIGTERM",
  "SIGTRAP",
  "SIGTSTP",
  "SIGTTIN",
  "SIGTTOU",
  "SIGUNUSED",
  "SIGURG",
  "SIGUSR1",
  "SIGUSR2",
  "SIGVTALRM",
  "SIGWINCH",
  "SIGXCPU",
  "SIGXFSZ",
  "SIGBREAK",
  "SIGLOST",
  "SIGINFO",
]);

export const Command = Schema.Struct({
  program: Schema.String,
  args: Schema.optional(Schema.Array(Schema.String)),
  directory: Schema.optional(Schema.String),
  environment: Schema.optional(Schema.Record(Schema.String, Schema.String)),
});

export const Id = Schema.Struct({ id: Schema.String });

const ExitCode = Schema.Finite.pipe(Schema.brand("ExitCode"));

export const ExitStatus = Schema.Union([
  Schema.TaggedStruct("Exited", { code: ExitCode }),
  Schema.TaggedStruct("Signaled", { signal: Signal }),
]);

export const KillOptions = Schema.Struct({
  killSignal: Schema.optional(Signal),
  forceKillAfter: Schema.optional(Schema.Duration),
});

export const toKillOptions = <E>(
  options: ChildProcess.KillOptions,
  fail: (reason: string) => E,
): Effect.Effect<typeof KillOptions.Type, E> =>
  Effect.gen(function* () {
    const input = options.forceKillAfter;

    if (input === undefined) {
      return { killSignal: options.killSignal, forceKillAfter: undefined };
    }

    const forceKillAfter = yield* Effect.fromOption(Duration.fromInput(input)).pipe(
      Effect.mapError(() => fail(`Invalid duration: ${Formatter.format(input)}`)),
    );

    return { killSignal: options.killSignal, forceKillAfter };
  });
