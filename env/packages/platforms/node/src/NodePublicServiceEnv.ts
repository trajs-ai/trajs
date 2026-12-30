import { PublicServiceEnv } from "@trajs/env";
import { Effect, Layer } from "effect";

export const layer: Layer.Layer<PublicServiceEnv.PublicServiceEnv> = Layer.succeed(
  PublicServiceEnv.PublicServiceEnv,
  PublicServiceEnv.make((port) => Effect.succeed(`http://127.0.0.1:${port}`)),
);
