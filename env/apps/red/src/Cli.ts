import { createServer } from "node:http";

import { NodeHttpServer } from "@effect/platform-node";
import * as RemoteFileSystem from "@trajs/env/remote/RemoteFileSystem";
import { Effect, Layer, Option } from "effect";
import { Command, Flag } from "effect/cli";
import * as HttpRouter from "effect/http/HttpRouter";
import type { ServeError } from "effect/http/HttpServerError";
import { RpcSerialization, RpcServer } from "effect/rpc";

import * as RedConfig from "#/RedConfig.ts";

const fileSystem = RemoteFileSystem.serverLayer.pipe(
  Layer.provide(RpcServer.layerProtocolWebsocket({ path: "/fs" })),
);

const app = HttpRouter.serve(fileSystem).pipe(Layer.provide(RpcSerialization.layerSchemaBinary()));

interface Flags {
  readonly config: string;
  readonly port: Option.Option<number>;
  readonly host: Option.Option<string>;
}

export const command: Command.Command<"red", Flags, {}, ServeError | RedConfig.RedConfigError> =
  Command.make(
    "red",
    {
      config: Flag.String("config").pipe(Flag.withDefault(RedConfig.defaultPath)),
      port: Flag.Int("port").pipe(Flag.optional),
      host: Flag.String("host").pipe(Flag.optional),
    },
    ({ config, port, host }) =>
      Effect.gen(function* () {
        const settings = yield* RedConfig.read(config);

        const server = NodeHttpServer.layer(() => createServer(), {
          port: Option.getOrElse(port, () => settings.port),
          host: Option.getOrElse(host, () => settings.host),
        });

        return yield* app.pipe(Layer.provide(server), Layer.launch);
      }),
  );
