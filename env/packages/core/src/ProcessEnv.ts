import { Context, Effect, Layer, Match, type Scope, type Sink, type Stream } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { ChildProcessSpawner } from "effect/process";

import * as Process from "#/internal/process.ts";
import { ProcessError } from "#/ProcessError.ts";
import type { Command, ExitStatus } from "#/ProcessTypes.ts";

export interface ProcessHandle {
  readonly stdout: Stream.Stream<Uint8Array, ProcessError>;

  readonly stderr: Stream.Stream<Uint8Array, ProcessError>;

  readonly stdin: Sink.Sink<void, Uint8Array, never, ProcessError>;

  readonly exit: Effect.Effect<ExitStatus, ProcessError>;

  readonly cancel: Effect.Effect<void, ProcessError>;
}

export interface ProcessEnv {
  readonly spawn: (command: Command) => Effect.Effect<ProcessHandle, ProcessError, Scope.Scope>;
}

export const ProcessEnv = Context.Service<ProcessEnv, ProcessEnv>("@trajs/env/ProcessEnv");

const errorOf = (program: string, error: PlatformError): ProcessError =>
  Match.value(error.reason).pipe(
    Match.tag("NotFound", () => ProcessError.notFound(program)),
    Match.tag("PermissionDenied", () => ProcessError.permissionDenied(program)),
    Match.orElse(() => ProcessError.failed(program, error)),
  );

export const layerChildProcessSpawner: Layer.Layer<
  ProcessEnv,
  never,
  ChildProcessSpawner.ChildProcessSpawner
> = Layer.effect(
  ProcessEnv,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

    return Process.make({
      spawn: (command) => spawner.spawn(command),
      mapError: errorOf,
    });
  }),
);
