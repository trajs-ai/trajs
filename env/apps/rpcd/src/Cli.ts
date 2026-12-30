import { createServer } from "node:http";

import { NodeHttpServer } from "@effect/platform-node";
import { layer as nodeCommand } from "@trajs/env-platform-node/NodeCommandEnv";
import { layer as nodeProcess } from "@trajs/env-platform-node/NodeProcessEnv";
import { layer as nodePty } from "@trajs/env-platform-node/NodePtyEnv";
import { serverLayer as runServer } from "@trajs/env/rpc/RpcCommandEnv";
import { serverLayer as processServer } from "@trajs/env/rpc/RpcProcessEnv";
import { serverLayer as ptyServer } from "@trajs/env/rpc/RpcPtyEnv";
import * as RpcSocket from "@trajs/env/rpc/RpcSocket";
import { Effect, Layer, Option } from "effect";
import { Command, Flag } from "effect/cli";
import { serve, type HttpRouter, type PathInput } from "effect/http/HttpRouter";
import type { ServeError } from "effect/http/HttpServerError";
import { RpcSerialization, RpcServer } from "effect/rpc";

import * as RpcConfig from "#/RpcConfig.ts";

const paths = {
  process: "/process",
  pty: "/pty",
  run: "/run",
} as const;

const config = Flag.String("config").pipe(Flag.withDefault(RpcConfig.defaultPath));

const port = Flag.Int("port").pipe(Flag.optional);

const host = Flag.String("host").pipe(Flag.optional);

interface Flags {
  readonly port: Option.Option<number>;
  readonly host: Option.Option<string>;
}

const addressOf = (settings: RpcConfig.RpcConfig, flags: Flags) => ({
  port: Option.isSome(flags.port) ? flags.port.value : settings.port,
  host: Option.isSome(flags.host) ? flags.host.value : settings.host,
});

const endpoint = <A, E, R>(
  server: Layer.Layer<A, E, R | RpcServer.Protocol>,
  path: PathInput,
): Layer.Layer<A, E, R | HttpRouter> =>
  server.pipe(
    Layer.provide(
      RpcServer.layerProtocolWebsocket({ path }).pipe(
        Layer.provide(RpcSerialization.layerSchemaBinary()),
      ),
    ),
  );

export const command: Command.Command<
  "env-rpcd",
  { readonly config: string } & Flags,
  {},
  ServeError | RpcConfig.RpcConfigError,
  never
> = Command.make("env-rpcd", { config, port, host }, ({ config, ...flags }) =>
  Effect.gen(function* () {
    const settings = yield* RpcConfig.read(config);

    const app = Layer.mergeAll(
      endpoint(processServer, paths.process),
      endpoint(ptyServer, paths.pty),
      endpoint(runServer, paths.run),
    );

    return yield* serve(app).pipe(
      Layer.provide(NodeHttpServer.layer(() => createServer(), addressOf(settings, flags))),
      Layer.provide(Layer.mergeAll(nodeProcess, nodePty, nodeCommand, RpcSocket.serverLayer)),
      Layer.launch,
    );
  }),
);
