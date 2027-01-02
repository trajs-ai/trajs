import { Effect, Layer, Match } from "effect";

import * as CommandEnv from "#/CommandEnv.ts";
import * as Process from "#/internal/process.ts";
import { ProcessEnv } from "#/ProcessEnv.ts";
import { ProcessError } from "#/ProcessError.ts";
import { PtyEnv } from "#/PtyEnv.ts";
import { RemoteChildProcessSpawner } from "#/remote/RemoteChildProcessSpawner.ts";
import type { RemoteChildProcessSpawnerError } from "#/remote/RemoteChildProcessSpawnerError.ts";
import { RemotePty } from "#/remote/RemotePty.ts";
import * as ShellEnv from "#/ShellEnv.ts";

const errorOf = (program: string, error: RemoteChildProcessSpawnerError): ProcessError =>
  Match.value(error.reason).pipe(
    Match.when({ _tag: "RemoteChildProcessSystemError", tag: "NotFound" }, () =>
      ProcessError.notFound(program),
    ),
    Match.when({ _tag: "RemoteChildProcessSystemError", tag: "PermissionDenied" }, () =>
      ProcessError.permissionDenied(program),
    ),
    Match.tag("RemoteChildProcessUnavailable", () => ProcessError.unavailable(program, error)),
    Match.orElse(() => ProcessError.failed(program, error)),
  );

export const processLayer: Layer.Layer<ProcessEnv, never, RemoteChildProcessSpawner> = Layer.effect(
  ProcessEnv,
  Effect.gen(function* () {
    const spawner = yield* RemoteChildProcessSpawner;

    return Process.make({
      spawn: (command) => spawner.spawn(command),
      mapError: errorOf,
    });
  }),
);

export const commandLayer: Layer.Layer<CommandEnv.CommandEnv, never, RemoteChildProcessSpawner> =
  CommandEnv.layerProcessEnv.pipe(Layer.provide(processLayer));

export const shellLayer = (
  options?: ShellEnv.LayerOptions,
): Layer.Layer<ShellEnv.ShellEnv, never, RemoteChildProcessSpawner> =>
  ShellEnv.layerProcessEnv(options).pipe(Layer.provide(processLayer));

export const ptyLayer: Layer.Layer<PtyEnv, never, RemotePty> = Layer.effect(PtyEnv, RemotePty);
