import type { E2BError, SandboxOperations } from "@alchemy.run/e2b/SandboxClient";
import { PortEnv } from "@trajs/env";
import type { RuntimeContext } from "alchemy/RuntimeContext";
import { Effect, Layer, Match } from "effect";

const errorOf = (port: number, error: E2BError): PortEnv.PortError =>
  Match.value(error).pipe(
    Match.tag("Unauthorized", "Forbidden", () => PortEnv.PortError.permissionDenied(port)),
    Match.orElse((cause) => PortEnv.PortError.failed(port, cause)),
  );

export const layer = (
  sandbox: Pick<SandboxOperations, "getTcpPort">,
): Layer.Layer<PortEnv.PortEnv, never, RuntimeContext> =>
  Layer.effect(
    PortEnv.PortEnv,
    Effect.gen(function* () {
      const context = yield* Effect.context<RuntimeContext>();

      return PortEnv.make((port) =>
        sandbox.getTcpPort(port).pipe(
          Effect.provideContext(context),
          Effect.map(({ url }) => url),
          Effect.mapError((error) => errorOf(port, error)),
        ),
      );
    }),
  );
