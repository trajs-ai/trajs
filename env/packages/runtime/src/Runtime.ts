import type { FileHandleEnv, FileSystemEnv, TerminalEnv } from "@trajs/env";
import type { Snapshot } from "@trajs/env-build";
import {
  Array,
  Context,
  Duration,
  Effect,
  Exit,
  Fiber,
  Predicate,
  Schedule,
  Scope,
  Stream,
} from "effect";

import type { RuntimeCapability } from "#/RuntimeCapability.ts";
import { type InstanceError, StartError } from "#/RuntimeError.ts";

export interface StartOptions {
  readonly environment?: Readonly<Record<string, string>> | undefined;
  readonly startupTimeout?: Duration.Input | undefined;
  readonly resources?:
    | {
        readonly cpuCount?: number | undefined;
        readonly memoryMB?: number | undefined;
      }
    | undefined;
}

export interface Instance {
  readonly id: string;
  readonly terminal: TerminalEnv.Terminal;
  readonly fileSystem: FileSystemEnv.FileSystem;
  readonly fileHandle: FileHandleEnv.FileHandle;
  readonly wait: Effect.Effect<TerminalEnv.Exit, InstanceError>;
  readonly stop: Effect.Effect<void, InstanceError>;
}

export interface Runtime {
  readonly capabilities: ReadonlyArray<RuntimeCapability>;
  readonly start: (
    snapshot: Snapshot,
    options?: StartOptions,
  ) => Effect.Effect<Instance, StartError, Scope.Scope>;
}

export const Runtime = Context.Service<Runtime, Runtime>()("@trajs/env-runtime/Runtime");

const requirements = (
  snapshot: Snapshot,
  options?: StartOptions,
): ReadonlyArray<RuntimeCapability> => {
  const required = Array.empty<RuntimeCapability>();

  if (options?.environment !== undefined) required.push("environment");

  if (options?.resources?.cpuCount !== undefined) required.push("resources.cpuCount");

  if (options?.resources?.memoryMB !== undefined) required.push("resources.memoryMB");

  if (snapshot.start.ready !== undefined) required.push("start.ready");

  return required;
};

const probe = (terminal: TerminalEnv.Terminal, [program, ...args]: Snapshot["start"]["cmd"]) =>
  Effect.gen(function* () {
    const process = yield* terminal.spawn({ program, args });

    // Drain both pipes without waiting for descendants to close them after exit.
    const pipes = Effect.all(
      [
        process.stdout.pipe(Stream.runDrain),
        process.stderr.pipe(Stream.runDrain),
        Stream.run(Stream.empty, process.stdin),
      ],
      { concurrency: "unbounded", discard: true },
    );

    return yield* Effect.raceFirst(process.exit, pipes.pipe(Effect.andThen(Effect.never)));
  }).pipe(
    Effect.scoped,
    Effect.repeat({
      schedule: Schedule.spaced("250 millis"),
      until: (exit) => Predicate.isTagged(exit, "Exited") && exit.code === 0,
    }),
    Effect.asVoid,
  );

const manage = (acquire: Effect.Effect<Instance, StartError, Scope.Scope>) =>
  Effect.uninterruptibleMask((restore) =>
    Effect.gen(function* () {
      const instance = yield* restore(acquire);

      const stop = yield* instance.stop.pipe(
        Effect.cachedWithTTL((exit) => (Exit.isSuccess(exit) ? Duration.infinity : Duration.zero)),
      );

      // The readiness race and later callers share one observation of the main process.
      const main = yield* Effect.forkScoped(instance.wait, { startImmediately: true });

      yield* Effect.addFinalizer(() => stop.pipe(Effect.ignore({ log: true })));

      return { ...instance, wait: Fiber.join(main), stop: stop.pipe(Effect.uninterruptible) };
    }),
  );

const ready = (snapshot: Snapshot, instance: Instance) => {
  const { artifact, start } = snapshot;

  const exited = instance.wait.pipe(
    Effect.mapError((cause) => StartError.failed(artifact, cause)),
    Effect.flatMap((exit) => Effect.fail(StartError.exited(artifact, exit))),
  );

  const check =
    start.ready === undefined
      ? Effect.void
      : probe(instance.terminal, start.ready.cmd).pipe(
          Effect.mapError((cause) => StartError.failed(artifact, cause)),
        );

  return Effect.raceFirst(exited, check);
};

export const make = (
  launch: Runtime["start"],
  { capabilities }: Pick<Runtime, "capabilities">,
): Runtime => ({
  capabilities,
  start: (snapshot, options) =>
    Effect.gen(function* () {
      const { artifact } = snapshot;

      const missing = requirements(snapshot, options).filter(
        (required) => !capabilities.includes(required),
      );

      if (Array.isArrayNonEmpty(missing)) {
        return yield* StartError.unsupported(artifact, missing);
      }

      const duration = Duration.fromInputUnsafe(options?.startupTimeout ?? "30 seconds");
      const scope = yield* Scope.fork(yield* Effect.scope);

      return yield* manage(launch(snapshot, options)).pipe(
        Effect.tap((instance) => ready(snapshot, instance)),
        Scope.provide(scope),
        Effect.timeoutOrElse({
          duration,
          orElse: () => Effect.fail(StartError.timedOut(artifact, duration)),
        }),
        Effect.onExitIf(Exit.isFailure, (exit) => Scope.close(scope, exit)),
      );
    }),
});
