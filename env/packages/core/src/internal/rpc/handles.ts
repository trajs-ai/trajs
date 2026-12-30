import { type Context, Effect, Exit, Layer, Schema, Scope } from "effect";
import { type Rpc, type RpcGroup, RpcServer } from "effect/rpc";

export const Id = Schema.Struct({ id: Schema.String });

const makeHandles = <A, E>(missing: (id: string) => E) =>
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

export const make =
  <A, E>(missing: (id: string) => E) =>
  <Rpcs extends Rpc.Any, Host, Handlers extends RpcGroup.HandlersFrom<Rpcs>>(
    group: RpcGroup.RpcGroup<Rpcs>,
    service: Context.Key<Host, Host>,
    build: (host: Host, handles: Effect.Success<ReturnType<typeof makeHandles<A, E>>>) => Handlers,
  ) => {
    const layers = Effect.gen(function* () {
      const host = yield* service;
      const handles = yield* makeHandles<A, E>(missing);
      const handlers = group.toLayer(build(host, handles));

      const server = RpcServer.layer(group, { onDisconnect: handles.disconnect }).pipe(
        Layer.provide(handlers),
      );

      return { handlers, server };
    });

    return {
      handlerLayer: layers.pipe(
        Effect.map(({ handlers }) => handlers),
        Layer.unwrap,
      ),
      serverLayer: layers.pipe(
        Effect.map(({ server }) => server),
        Layer.unwrap,
      ),
    };
  };
