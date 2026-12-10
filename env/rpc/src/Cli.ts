import { createServer } from "node:http";

import { NodeHttpServer } from "@effect/platform-node";
import * as FileSystemEnv from "@trajs/env/FileSystemEnv";
import * as TerminalEnv from "@trajs/env/TerminalEnv";
import { Layer } from "effect";
import { Command, Flag } from "effect/cli";
import { serve } from "effect/http/HttpRouter";
import type { ServeError } from "effect/http/HttpServerError";
import { RpcSerialization, RpcServer } from "effect/rpc";

import { serverLayer as fileSystemServer } from "#/RpcFileSystemEnv.ts";
import { serverLayer as terminalServer } from "#/RpcTerminalEnv.ts";

// The client opens the same path over a WebSocket.
const path = "/rpc";

const port = Flag.Int("port").pipe(Flag.withDefault(8484));

// The server answers any caller, so it listens on the loopback address unless
// another one is asked for.
const host = Flag.String("host").pipe(Flag.withDefault("127.0.0.1"));

const serveWebsocket = <A, E, R>(
  server: Layer.Layer<A, E, R | RpcServer.Protocol>,
  options: { readonly port: number; readonly host: string },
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
  { readonly port: number; readonly host: string },
  {},
  ServeError,
  FileSystemEnv.FileSystem
> = Command.make("file-system", { port, host }, (config) =>
  serveWebsocket(fileSystemServer, config).pipe(Layer.launch),
);

const terminal: Command.Command<
  "terminal",
  { readonly port: number; readonly host: string },
  {},
  ServeError,
  TerminalEnv.Terminal
> = Command.make("terminal", { port, host }, (config) =>
  serveWebsocket(terminalServer, config).pipe(Layer.launch),
);

export const command: Command.Command<
  "env-rpc",
  {},
  {},
  ServeError,
  FileSystemEnv.FileSystem | TerminalEnv.Terminal
> = Command.make("env-rpc").pipe(Command.withSubcommands([fileSystem, terminal]));
