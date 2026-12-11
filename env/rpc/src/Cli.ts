import { createServer } from "node:http";

import { NodeHttpServer } from "@effect/platform-node";
import * as FileSystemEnv from "@trajs/env/FileSystemEnv";
import * as TerminalEnv from "@trajs/env/TerminalEnv";
import { Effect, Layer, Option } from "effect";
import { Command, Flag } from "effect/cli";
import { serve } from "effect/http/HttpRouter";
import type { ServeError } from "effect/http/HttpServerError";
import { RpcSerialization, RpcServer } from "effect/rpc";

import * as RpcConfig from "#/RpcConfig.ts";
import { serverLayer as fileSystemServer } from "#/RpcFileSystemEnv.ts";
import { serverLayer as terminalServer } from "#/RpcTerminalEnv.ts";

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

// A server answers on its own table, then on the shared settings.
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
  FileSystemEnv.FileSystem
> = Command.make("file-system", { config, port, host }, ({ config, ...flags }) =>
  Effect.gen(function* () {
    const settings = yield* RpcConfig.read(config);

    return yield* serveWebsocket(
      fileSystemServer,
      addressOf(settings, settings.filesystem, flags),
    ).pipe(Layer.launch);
  }),
);

const terminal: Command.Command<
  "terminal",
  { readonly config: string } & Flags,
  {},
  ServeError | RpcConfig.RpcConfigError,
  TerminalEnv.Terminal
> = Command.make("terminal", { config, port, host }, ({ config, ...flags }) =>
  Effect.gen(function* () {
    const settings = yield* RpcConfig.read(config);

    return yield* serveWebsocket(
      terminalServer,
      addressOf(settings, settings.terminal, flags),
    ).pipe(Layer.launch);
  }),
);

export const command: Command.Command<
  "env-rpc",
  {},
  {},
  ServeError | RpcConfig.RpcConfigError,
  FileSystemEnv.FileSystem | TerminalEnv.Terminal
> = Command.make("env-rpc").pipe(Command.withSubcommands([fileSystem, terminal]));
