import { type Cause, Deferred, Effect, Exit, Redacted, Scope } from "effect";
import type { Socket } from "effect/socket";

import type * as RemoteSocket from "#/remote/RemoteSocket.ts";

type Id = typeof RemoteSocket.Id.Type;

interface Session<A> extends Id {
  readonly handle: A;
}

type Open<A, E> = () => Effect.Effect<A, E, Scope.Scope>;

type Run = (
  reader: Socket.Reader,
  writer: Socket.Writer,
) => Effect.Effect<void, Socket.SocketError, Scope.Scope>;

export interface Sessions<A, E> extends RemoteSocket.Server {
  readonly claim: (
    ticket: RemoteSocket.Ticket,
    open: Open<A, E>,
    connect: (handle: A) => Run,
  ) => Effect.Effect<Session<A>, E>;

  readonly get: (
    method: string,
    id: Id,
    options?: { readonly allowClosing: boolean },
  ) => Effect.Effect<A, E>;

  readonly observe: <B>(
    method: string,
    id: Id,
    wait: (handle: A) => Effect.Effect<B, E>,
  ) => Effect.Effect<B, E>;

  readonly close: (id: Id) => Effect.Effect<void, E>;
}

interface Pending<A, E> {
  readonly start: Deferred.Deferred<{
    readonly open: Open<A, E>;
    readonly connect: (handle: A) => Run;
  }>;
  readonly result: Deferred.Deferred<Session<A>, E>;
}

interface Active<A, E> {
  readonly handle: A;
  readonly stop: Deferred.Deferred<void>;
  readonly closed: Deferred.Deferred<void, E>;
}

export const make = <A, E>(
  invalidTicket: E,
  invalidHandle: (method: string) => E,
  closeError: (cause: Cause.Cause<never>) => E,
): Sessions<A, E> => {
  const pending = new Map<string, Pending<A, E>>();
  const active = new Map<string, Active<A, E>>();

  const accept = Effect.fnUntraced(function* (socket: Socket.Socket) {
    const reader = yield* socket.reader;
    const writer = yield* socket.writer;
    const ticket = crypto.randomUUID();
    const id = crypto.randomUUID();

    const entry: Pending<A, E> = {
      start: Deferred.makeUnsafe(),
      result: Deferred.makeUnsafe(),
    };

    const scope = yield* Scope.make();
    const closed = yield* Deferred.make<void, E>();

    yield* Effect.addFinalizer((exit) =>
      Scope.close(scope, exit).pipe(
        Effect.onExit((result) => {
          pending.delete(ticket);
          active.delete(id);
          Deferred.doneUnsafe(entry.result, Effect.fail(invalidTicket));

          return Exit.isSuccess(result)
            ? Deferred.succeed(closed, undefined)
            : Deferred.fail(closed, closeError(result.cause));
        }),
      ),
    );

    pending.set(ticket, entry);
    yield* writer.write(ticket);

    const expire = Effect.sleep("30 seconds").pipe(
      Effect.andThen(() => (pending.delete(ticket) ? Effect.void : Effect.never)),
    );

    const start = Effect.gen(function* () {
      const request = yield* Deferred.await(entry.start).pipe(Effect.raceFirst(expire));

      if (!request) return;

      const handle = yield* request.open().pipe(Scope.provide(scope));

      return { handle, run: request.connect(handle) };
    });

    // Until spawn returns, a read can only indicate premature data or a disconnect.
    const session = yield* start.pipe(
      Effect.catch((failure) => Deferred.fail(entry.result, failure).pipe(Effect.asVoid)),
      Effect.raceFirst(reader.pull.pipe(Effect.asVoid)),
    );

    if (!session) return;

    const stop = yield* Deferred.make<void>();

    active.set(id, { handle: session.handle, stop, closed });
    yield* Effect.addFinalizer(() => Deferred.succeed(stop, undefined));
    yield* Deferred.succeed(entry.result, { id: Redacted.make(id), handle: session.handle });

    yield* session
      .run(reader, writer)
      .pipe(Scope.provide(scope), Effect.raceFirst(Deferred.await(stop)));
  });

  const lookup = (method: string, { id }: Id, allowClosing = false) =>
    Effect.suspend(() => {
      const session = active.get(Redacted.value(id));

      return session && (allowClosing || !Deferred.isDoneUnsafe(session.stop))
        ? Effect.succeed(session)
        : Effect.fail(invalidHandle(method));
    });

  return {
    accept: (socket) => accept(socket).pipe(Effect.scoped),
    claim: (ticket, open, connect) =>
      Effect.suspend(() => {
        const key = Redacted.value(ticket);
        const entry = pending.get(key);

        if (!entry) return Effect.fail(invalidTicket);

        pending.delete(key);
        Deferred.doneUnsafe(entry.start, Effect.succeed({ open, connect }));

        return Deferred.await(entry.result);
      }),
    get: (method, id, options) =>
      lookup(method, id, options?.allowClosing).pipe(Effect.map(({ handle }) => handle)),
    observe: Effect.fnUntraced(function* (method, id, wait) {
      const { handle, stop } = yield* lookup(method, id);

      const stopped = Deferred.await(stop).pipe(
        Effect.andThen(() => Effect.fail(invalidHandle(method))),
      );

      return yield* wait(handle).pipe(Effect.raceFirst(stopped));
    }),
    close: ({ id }) =>
      Effect.suspend(() => {
        const session = active.get(Redacted.value(id));

        if (!session) return Effect.void;

        Deferred.doneUnsafe(session.stop, Effect.void);

        return Deferred.await(session.closed);
      }),
  };
};

export const acquire = Effect.fnUntraced(function* <A extends Id, E>(
  open: Effect.Effect<A, E, Scope.Scope>,
  release: (session: Id) => Effect.Effect<void, E>,
) {
  const scope = yield* Scope.fork(yield* Effect.scope, "sequential");
  const disconnect = Scope.close(scope, Exit.void);

  const session = yield* open.pipe(
    Scope.provide(scope),
    Effect.onError(() => disconnect),
  );

  const close = yield* release({ id: session.id }).pipe(Effect.ensuring(disconnect), Effect.cached);

  return { ...session, close };
});
