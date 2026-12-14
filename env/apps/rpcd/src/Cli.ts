import { createServer } from "node:http";

import { NodeHttpServer } from "@effect/platform-node";
import { layer as nodeFileSystem } from "@trajs/env-platform-node/NodeFileSystemEnv";
import { layer as nodeProcess } from "@trajs/env-platform-node/NodeProcessEnv";
import { serverLayer as fileHandleServer } from "@trajs/env-rpc/RpcFileHandleEnv";
import { serverLayer as fileSystemServer } from "@trajs/env-rpc/RpcFileSystemEnv";
import { serverLayer as processServer } from "@trajs/env-rpc/RpcProcessEnv";
import { Effect, Layer, Option } from "effect";
import { Command, Flag } from "effect/cli";
import { serve, type HttpRouter, type PathInput } from "effect/http/HttpRouter";
import type { ServeError } from "effect/http/HttpServerError";
import { RpcSerialization, RpcServer } from "effect/rpc";

import * as RpcConfig from "#/RpcConfig.ts";

// One server carries every service, so each one is told apart by a path rather
// than by a port. A client opens the same path over a WebSocket.
const paths = {
  fileSystem: "/file-system",
  fileHandle: "/file-handle",
  process: "/process",
} as const;

const config = Flag.String("config").pipe(Flag.withDefault(RpcConfig.defaultPath));

// A flag states an address for one run, so it wins over the file.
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

// Registering a server adds its upgrade handler as a route of the enclosing
// router, so every server shares the one HTTP server built below.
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

    // Every service registers its own route on the router that `serve` builds.
    const app = Layer.mergeAll(
      endpoint(fileSystemServer, paths.fileSystem),
      endpoint(fileHandleServer, paths.fileHandle),
      endpoint(processServer, paths.process),
    );

    return yield* serve(app).pipe(
      Layer.provide(NodeHttpServer.layer(() => createServer(), addressOf(settings, flags))),
      Layer.provide(Layer.mergeAll(nodeFileSystem, nodeProcess)),
      Layer.launch,
    );
  }),
);
