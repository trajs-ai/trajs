import { RuntimeContext, type BaseRuntimeContext } from "alchemy/RuntimeContext";
import { Effect } from "effect";

/**
 * R2's client asks for `RuntimeContext`, so a call is handed the runtime its
 * layer was built in.
 */
export const inR2 = <A, E>(
  runtime: BaseRuntimeContext,
  effect: Effect.Effect<A, E, RuntimeContext>,
): Effect.Effect<A, E> => Effect.provideService(effect, RuntimeContext, runtime);
