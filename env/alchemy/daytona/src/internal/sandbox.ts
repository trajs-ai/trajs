import { RuntimeContext, type BaseRuntimeContext } from "alchemy/RuntimeContext";
import { Effect, Stream } from "effect";
import type { Scope } from "effect/Scope";

/**
 * A declared sandbox resolves its id and tokens through `RuntimeContext`, so a
 * call is handed the runtime its layer was built in.
 */
export const inSandbox = <A, E>(
  runtime: BaseRuntimeContext,
  effect: Effect.Effect<A, E, RuntimeContext>,
): Effect.Effect<A, E> => Effect.provideService(effect, RuntimeContext, runtime);

export const inSandboxScope = <A, E>(
  runtime: BaseRuntimeContext,
  effect: Effect.Effect<A, E, RuntimeContext | Scope>,
): Effect.Effect<A, E, Scope> => Effect.provideService(effect, RuntimeContext, runtime);

export const inSandboxStream = <A, E>(
  runtime: BaseRuntimeContext,
  stream: Stream.Stream<A, E, RuntimeContext>,
): Stream.Stream<A, E> => Stream.provideService(stream, RuntimeContext, runtime);
