import type { Effect, PlatformError, Sink, Stream } from "effect";
import type { ChildProcess } from "effect/process";

import type { Client } from "#/remote/RemoteChildProcessSpawner.ts";
import type { RemoteChildProcessSpawnerError } from "#/remote/RemoteChildProcessSpawnerError.ts";

type Spawn = Parameters<Client["spawn"]>[0];

export interface Command {
  readonly request: Omit<Spawn, "ticket">;
  readonly inputs: ReadonlyMap<number, Stream.Stream<Uint8Array, PlatformError.PlatformError>>;
  readonly outputs: ReadonlyMap<
    number,
    Sink.Sink<Uint8Array, Uint8Array, never, PlatformError.PlatformError>
  >;
}

export interface Commands {
  readonly normalize: (
    command: ChildProcess.Command,
    drain: Spawn["drain"],
  ) => Effect.Effect<Command, RemoteChildProcessSpawnerError>;

  readonly toCommand: (request: Spawn) => ChildProcess.Command;
}
