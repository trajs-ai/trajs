import type { FileHandleEnv, FileSystemEnv, ProcessEnv } from "@trajs/env";
import { Resources, type Snapshot } from "@trajs/env-build";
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

export interface StartOptions<C extends RuntimeCapability = RuntimeCapability> {
  readonly environment?: Readonly<Record<string, string>> | undefined;
  readonly startupTimeout?: Duration.Input | undefined;
  readonly resources?: Resources.Resources<Extract<C, Resources.Capability>> | undefined;
}

export interface Instance {
  readonly id: string;
  readonly process: ProcessEnv.ProcessEnv;
  readonly fileSystem: FileSystemEnv.FileSystemEnv;
  readonly fileHandle: FileHandleEnv.FileHandleEnv;
  readonly wait: Effect.Effect<ProcessEnv.Exit, InstanceError>;
  readonly stop: Effect.Effect<void, InstanceError>;
}

export interface Runtime<C extends RuntimeCapability = RuntimeCapability> {
  readonly capabilities: ReadonlyArray<C>;
  readonly start: <R extends C>(
    snapshot: Snapshot,
    options?: StartOptions<R>,
  ) => Effect.Effect<Instance, StartError, Scope.Scope>;
}

export const Runtime = Context.Service<Runtime, Runtime>()("@trajs/env-runtime/Runtime");

const requirements = (
  snapshot: Snapshot,
  options?: StartOptions,
): ReadonlyArray<RuntimeCapability> => {
  const required = Array.empty<RuntimeCapability>();

  if (options?.environment !== undefined) required.push("environment");

  if (options?.resources !== undefined) required.push(...Resources.requirements(options.resources));

  if (snapshot.start.ready !== undefined) required.push("start.ready");

  return required;
};

const probe = (processHost: ProcessEnv.ProcessEnv, [program, ...args]: Snapshot["start"]["cmd"]) =>
  Effect.gen(function* () {
    const process = yield* processHost.spawn({ program, args });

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
      : probe(instance.process, start.ready.cmd).pipe(
          Effect.mapError((cause) => StartError.failed(artifact, cause)),
        );

  return Effect.raceFirst(exited, check);
};

export const make = <const Cs extends ReadonlyArray<RuntimeCapability>>(
  launch: Runtime["start"],
  { capabilities }: { readonly capabilities: Cs },
): Runtime<Cs[number]> => ({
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
