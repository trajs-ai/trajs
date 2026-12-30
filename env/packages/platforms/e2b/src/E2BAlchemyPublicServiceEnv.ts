import type { E2BError, SandboxOperations } from "@alchemy.run/e2b/SandboxClient";
import { PublicServiceEnv } from "@trajs/env";
import type { RuntimeContext } from "alchemy/RuntimeContext";
import { Effect, Layer, Match } from "effect";

const errorOf = (port: number, error: E2BError): PublicServiceEnv.PublicServiceError =>
  Match.value(error).pipe(
    Match.tag("Unauthorized", "Forbidden", () =>
      PublicServiceEnv.PublicServiceError.permissionDenied(port),
    ),
    Match.orElse((cause) => PublicServiceEnv.PublicServiceError.failed(port, cause)),
  );

export const layer = (
  sandbox: Pick<SandboxOperations, "getTcpPort">,
): Layer.Layer<PublicServiceEnv.PublicServiceEnv, never, RuntimeContext> =>
  Layer.effect(
    PublicServiceEnv.PublicServiceEnv,
    Effect.gen(function* () {
      const context = yield* Effect.context<RuntimeContext>();

      return PublicServiceEnv.make((port) =>
        sandbox.getTcpPort(port).pipe(
          Effect.provideContext(context),
          Effect.map(({ url }) => url),
          Effect.mapError((error) => errorOf(port, error)),
        ),
      );
    }),
  );
