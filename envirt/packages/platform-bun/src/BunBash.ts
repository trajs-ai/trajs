import * as BunFileSystem from "@effect/platform-bun/BunFileSystem";
import * as BunPath from "@effect/platform-bun/BunPath";
import { Bash } from "@trajs/envirt";
import { Layer } from "effect";

import * as Wasi from "#/internal/wasi.ts";

export const layer: Bash.HostLayer = Bash.makeHostLayer(
  Layer.merge(BunFileSystem.layer, BunPath.layer),
  Wasi.layer,
);
