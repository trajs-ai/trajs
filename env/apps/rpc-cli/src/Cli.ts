import { createServer } from "node:http";

import { NodeHttpServer, NodeServices } from "@effect/platform-node";
import { NodeFileSystemEnv } from "@trajs/env-platform-node";
import { serverLayer as fileHandleServer } from "@trajs/env-rpc/RpcFileHandleEnv";
import { serverLayer as fileSystemServer } from "@trajs/env-rpc/RpcFileSystemEnv";
import { serverLayer as terminalServer } from "@trajs/env-rpc/RpcTerminalEnv";
import { Effect, Layer, Option } from "effect";
import { Command, Flag } from "effect/cli";
import { serve } from "effect/http/HttpRouter";
import type { ServeError } from "effect/http/HttpServerError";
import { RpcSerialization, RpcServer } from "effect/rpc";

import * as NodeTerminalEnv from "#/internal/NodeTerminal.ts";
import * as RpcConfig from "#/RpcConfig.ts";

// The client opens the same path over a WebSocket.
const path = "/rpc";

const config = Flag.String("config").pipe(Flag.withDefault(RpcConfig.defaultPath));

// A flag states an address for one run, so it wins over the file.
const port = Flag.Int("port").pipe(Flag.optional);

const host = Flag.String("host").pipe(Flag.optional);

interface Address {
  readonly port: number;
  readonly host: string;
}

interface Flags {
  readonly port: Option.Option<number>;
  readonly host: Option.Option<string>;
}

const addressOf = (
  config: RpcConfig.RpcConfig,
  server: RpcConfig.Server | undefined,
  flags: Flags,
): Address => ({
  port: Option.isSome(flags.port) ? flags.port.value : (server?.port ?? config.port),
  host: Option.isSome(flags.host) ? flags.host.value : (server?.host ?? config.host),
});

const serveWebsocket = <A, E, R>(
  server: Layer.Layer<A, E, R | RpcServer.Protocol>,
  options: Address,
) => {
  const app = server.pipe(
    Layer.provide(
      RpcServer.layerProtocolWebsocket({ path }).pipe(
        Layer.provide(RpcSerialization.layerSchemaBinary()),
      ),
    ),
  );

  return serve(app).pipe(Layer.provide(NodeHttpServer.layer(() => createServer(), options)));
};

const fileSystem: Command.Command<
  "file-system",
  { readonly config: string } & Flags,
  {},
  ServeError | RpcConfig.RpcConfigError,
  never
> = Command.make("file-system", { config, port, host }, ({ config, ...flags }) =>
  Effect.gen(function* () {
    const settings = yield* RpcConfig.read(config);

    return yield* serveWebsocket(
      fileSystemServer,
      addressOf(settings, settings.filesystem, flags),
    ).pipe(Layer.launch, Effect.provide(NodeFileSystemEnv.layerFileSystem));
  }),
);

// A handle outlives the request that opens it, so its server keeps one scope
// per handle and closes it when the client does.
const fileHandle: Command.Command<
  "file-handle",
  { readonly config: string } & Flags,
  {},
  ServeError | RpcConfig.RpcConfigError,
  never
> = Command.make("file-handle", { config, port, host }, ({ config, ...flags }) =>
  Effect.gen(function* () {
    const settings = yield* RpcConfig.read(config);

    return yield* serveWebsocket(
      fileHandleServer,
      addressOf(settings, settings.fileHandle, flags),
    ).pipe(Layer.launch, Effect.provide(NodeFileSystemEnv.layerFileHandle));
  }),
);

// No platform package carries a terminal yet, so the command line adapts the
// spawner itself.
const terminalHost = NodeTerminalEnv.layer.pipe(Layer.provide(NodeServices.layer));

const terminal: Command.Command<
  "terminal",
  { readonly config: string } & Flags,
  {},
  ServeError | RpcConfig.RpcConfigError,
  never
> = Command.make("terminal", { config, port, host }, ({ config, ...flags }) =>
  Effect.gen(function* () {
    const settings = yield* RpcConfig.read(config);

    return yield* serveWebsocket(
      terminalServer,
      addressOf(settings, settings.terminal, flags),
    ).pipe(Layer.launch, Effect.provide(terminalHost));
  }),
);

export const command: Command.Command<
  "env-rpc-cli",
  {},
  {},
  ServeError | RpcConfig.RpcConfigError,
  never
> = Command.make("env-rpc-cli").pipe(Command.withSubcommands([fileHandle, fileSystem, terminal]));
