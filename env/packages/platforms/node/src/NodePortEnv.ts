import { PortEnv } from "@trajs/env";
import { Effect, Layer } from "effect";

export const layer: Layer.Layer<PortEnv.PortEnv> = Layer.succeed(
  PortEnv.PortEnv,
  PortEnv.make((port) => Effect.succeed(`http://127.0.0.1:${port}`)),
);
