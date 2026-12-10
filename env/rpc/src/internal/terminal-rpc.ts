import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import { terminalRpcError } from "#/internal/terminal-rpc-error.ts";

// The signals `ChildProcess` names, so an exit and a kill carry the same set.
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

const Pty = Schema.Struct({
  columns: Schema.Finite,
  rows: Schema.Finite,
});

const Command = Schema.Struct({
  program: Schema.String,
  args: Schema.optional(Schema.Array(Schema.String)),
  directory: Schema.optional(Schema.String),
  environment: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  pty: Schema.optional(Pty),
});

// The exit carries the brand `ChildProcessSpawner` gives an exit code, so a
// decoded value is the status a process reports.
const ExitCode = Schema.Finite.pipe(Schema.brand("ExitCode"));

const Exit = Schema.Union([
  Schema.TaggedStruct("Exited", { code: ExitCode }),
  Schema.TaggedStruct("Signaled", { signal: Signal }),
]);

const KillOptions = Schema.Struct({
  killSignal: Schema.optional(Signal),
  forceKillAfter: Schema.optional(Schema.Duration),
});

const ProcessId = Schema.Struct({ id: Schema.String });

// A process outlives the request that spawned it, so a spawned process answers
// an id and every later call names that id.
export const terminalRpc = RpcGroup.make(
  Rpc.make("spawn", {
    payload: { command: Command },
    success: ProcessId,
    error: terminalRpcError,
  }),
  Rpc.make("stdout", {
    payload: ProcessId,
    success: Schema.Uint8Array,
    error: terminalRpcError,
    stream: true,
  }),
  Rpc.make("stderr", {
    payload: ProcessId,
    success: Schema.Uint8Array,
    error: terminalRpcError,
    stream: true,
  }),
  Rpc.make("stdin", {
    payload: { id: Schema.String, data: Schema.Uint8Array },
    error: terminalRpcError,
  }),
  Rpc.make("exit", {
    payload: ProcessId,
    success: Exit,
    error: terminalRpcError,
  }),
  Rpc.make("kill", {
    payload: { id: Schema.String, options: Schema.optional(KillOptions) },
    error: terminalRpcError,
  }),
  Rpc.make("close", {
    payload: ProcessId,
    error: terminalRpcError,
  }),
);

export type Rpcs = RpcGroup.Rpcs<typeof terminalRpc>;

export type Command = typeof Command.Type;

export type Exit = typeof Exit.Type;

export type KillOptions = typeof KillOptions.Type;
