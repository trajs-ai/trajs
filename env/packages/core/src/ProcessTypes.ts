import { Schema } from "effect";

const Signal = Schema.Literals([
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

export type Command = typeof Command.Type;

export const ExitStatus = Schema.TaggedUnion({
  Exited: { code: Schema.Int.pipe(Schema.brand("ExitCode")) },
  Signaled: { signal: Signal },
  ReportedCode: { code: Schema.Int },
  Cancelled: {},
  Unknown: { status: Schema.String },
});

export type ExitStatus = typeof ExitStatus.Type;
