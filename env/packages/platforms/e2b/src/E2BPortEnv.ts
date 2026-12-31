import {
  DEFAULT_DOMAIN,
  SandboxConnection,
  type SandboxConnectionConfig,
} from "@distilled.cloud/e2b/Credentials";
import { PortEnv } from "@trajs/env";
import { Effect, Layer } from "effect";

const make = ({ sandboxId, domain = DEFAULT_DOMAIN }: SandboxConnectionConfig) =>
  PortEnv.make((port) => {
    const label = `${port}-${sandboxId}`;

    if (label.length > 63 || !/^[a-z0-9-]+[a-z0-9]$/i.test(label)) {
      const cause = new Error("Invalid E2B sandbox host label");

      return Effect.fail(PortEnv.PortError.failed(port, cause));
    }

    return Effect.succeed(`https://${label}.${domain}`);
  });

export const layer: Layer.Layer<PortEnv.PortEnv, never, SandboxConnection> = Layer.effect(
  PortEnv.PortEnv,
  SandboxConnection.pipe(Effect.map(make)),
);
