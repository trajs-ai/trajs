import { Effect, Exit, Schema, Scope } from "effect";
import type { Rpc } from "effect/rpc";

export const Id = Schema.Struct({ id: Schema.String });

export const make = <A, E>(missing: (id: string) => E) =>
  Effect.gen(function* () {
    const owner = yield* Effect.scope;

    const handles = new Map<
      string,
      { client: Rpc.ServerClient; scope: Scope.Closeable; handle: A }
    >();

    let next = 0;

    const open = (client: Rpc.ServerClient, acquire: Effect.Effect<A, E, Scope.Scope>) =>
      Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          const scope = yield* Scope.fork(owner);

          const handle = yield* restore(acquire.pipe(Scope.provide(scope))).pipe(
            Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause))),
          );

          const id = String(next++);

          handles.set(id, { client, scope, handle });
          yield* Scope.addFinalizer(
            scope,
            Effect.sync(() => handles.delete(id)),
          );

          return { id };
        }),
      );

    const get = (client: Rpc.ServerClient, id: string) =>
      Effect.suspend(() => {
        const entry = handles.get(id);

        return entry?.client === client ? Effect.succeed(entry.handle) : Effect.fail(missing(id));
      });

    const close = (client: Rpc.ServerClient, id: string) =>
      Effect.suspend(() => {
        const entry = handles.get(id);

        return entry?.client === client ? Scope.close(entry.scope, Exit.void) : Effect.void;
      });

    const disconnect = (clientId: number) =>
      Effect.forEach(
        handles.values(),
        ({ client, scope }) =>
          client.id === clientId ? Scope.close(scope, Exit.void) : Effect.void,
        { discard: true, concurrency: "unbounded" },
      );

    return { open, get, close, disconnect };
  });
