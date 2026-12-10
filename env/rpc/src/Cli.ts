import { createServer } from "node:http";

import { NodeHttpServer } from "@effect/platform-node";
import * as FileSystemEnv from "@trajs/env/FileSystemEnv";
import * as TerminalEnv from "@trajs/env/TerminalEnv";
import { Layer } from "effect";
import { Command, Flag } from "effect/cli";
import { serve } from "effect/http/HttpRouter";
import type { ServeError } from "effect/http/HttpServerError";
import { RpcSerialization, RpcServer } from "effect/rpc";

import { layer as fileSystemServer } from "#/FileSystemRpcServer.ts";
import { layer as terminalServer } from "#/TerminalRpcServer.ts";

// The client opens the same path over a WebSocket.
const path = "/rpc";

const port = Flag.Int("port").pipe(Flag.withDefault(8484));

const serveWebsocket = <A, E, R>(
  server: Layer.Layer<A, E, R | RpcServer.Protocol>,
  port: number,
) => {
  const app = server.pipe(
    Layer.provide(
      RpcServer.layerProtocolWebsocket({ path }).pipe(
        Layer.provide(RpcSerialization.layerSchemaBinary()),
      ),
    ),
  );

  return serve(app).pipe(Layer.provide(NodeHttpServer.layer(() => createServer(), { port })));
};

const fileSystem: Command.Command<
  "file-system",
  { readonly port: number },
  {},
  ServeError,
  FileSystemEnv.FileSystem
> = Command.make("file-system", { port }, (config) =>
  serveWebsocket(fileSystemServer, config.port).pipe(Layer.launch),
);

const terminal: Command.Command<
  "terminal",
  { readonly port: number },
  {},
  ServeError,
  TerminalEnv.Terminal
> = Command.make("terminal", { port }, (config) =>
  serveWebsocket(terminalServer, config.port).pipe(Layer.launch),
);

export const command: Command.Command<
  "env-rpc",
  {},
  {},
  ServeError,
  FileSystemEnv.FileSystem | TerminalEnv.Terminal
> = Command.make("env-rpc").pipe(Command.withSubcommands([fileSystem, terminal]));
