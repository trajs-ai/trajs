import { createServer } from "node:http";

import { NodeHttpServer } from "@effect/platform-node";
import { NodeProcessLayers } from "@trajs/env-platform-node/NodeServices";
import { commandRpc, handlerLayer as commandHandlers } from "@trajs/env/rpc/RpcCommandEnv";
import { handlerLayer as processHandlers, processRpc } from "@trajs/env/rpc/RpcProcessEnv";
import { handlerLayer as ptyHandlers, ptyRpc } from "@trajs/env/rpc/RpcPtyEnv";
import { handlerLayer as shellHandlers, shellRpc } from "@trajs/env/rpc/RpcShellEnv";
import * as RpcSocket from "@trajs/env/rpc/RpcSocket";
import { Effect, Layer, Option } from "effect";
import { Command, Flag } from "effect/cli";
import * as HttpRouter from "effect/http/HttpRouter";
import type { ServeError } from "effect/http/HttpServerError";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import { RpcSerialization, RpcServer } from "effect/rpc";

import * as RpcConfig from "#/RpcConfig.ts";

const commands = commandRpc.prefix("command.");
const shells = shellRpc.prefix("shell.");
const processes = processRpc.prefix("process.");
const terminals = ptyRpc.prefix("pty.");

const rpc = commands.merge(shells, processes, terminals);

const runs = Layer.merge(
  commands
    .toLayerHandler("command.run", commandRpc.accessHandler("run"))
    .pipe(Layer.provide(commandHandlers)),
  shells
    .toLayerHandler("shell.run", shellRpc.accessHandler("run"))
    .pipe(Layer.provide(shellHandlers)),
);

const sessions = Layer.merge(
  processes
    .toLayer(
      Effect.all({
        "process.spawn": processRpc.accessHandler("spawn"),
        "process.exit": processRpc.accessHandler("exit"),
        "process.cancel": processRpc.accessHandler("cancel"),
        "process.close": processRpc.accessHandler("close"),
      }),
    )
    .pipe(Layer.provide(processHandlers)),
  terminals
    .toLayer(
      Effect.all({
        "pty.open": ptyRpc.accessHandler("open"),
        "pty.resize": ptyRpc.accessHandler("resize"),
        "pty.exit": ptyRpc.accessHandler("exit"),
        "pty.cancel": ptyRpc.accessHandler("cancel"),
        "pty.close": ptyRpc.accessHandler("close"),
      }),
    )
    .pipe(Layer.provide(ptyHandlers)),
);

const control = HttpRouter.add(
  "GET",
  "/",
  RpcServer.toHttpEffectWebsocket(rpc).pipe(
    Effect.flatten,
    Effect.scoped,
    Effect.provide(sessions, { local: true }),
  ),
);

const data = HttpRouter.add("GET", "/socket", (request) =>
  Effect.gen(function* () {
    const server = yield* RpcSocket.Server;
    const socket = yield* request.upgrade;
    yield* server.accept(socket);

    return HttpServerResponse.empty();
  }),
);

const app = HttpRouter.serve(Layer.merge(control, data)).pipe(
  Layer.provide(runs),
  Layer.provide(
    Layer.mergeAll(NodeProcessLayers, RpcSocket.serverLayer, RpcSerialization.layerSchemaBinary()),
  ),
);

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

export const command: Command.Command<
  "env-rpcd",
  { readonly config: string } & Flags,
  {},
  ServeError | RpcConfig.RpcConfigError,
  never
> = Command.make("env-rpcd", { config, port, host }, ({ config, ...flags }) =>
  Effect.gen(function* () {
    const settings = yield* RpcConfig.read(config);

    return yield* app.pipe(
      Layer.provide(NodeHttpServer.layer(() => createServer(), addressOf(settings, flags))),
      Layer.launch,
    );
  }),
);
