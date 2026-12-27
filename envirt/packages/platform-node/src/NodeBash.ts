import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { Bash } from "@trajs/envirt";
import { Layer } from "effect";

import * as Wasi from "#/internal/wasi.ts";

export const layer: Bash.HostLayer = Bash.makeHostLayer(
  Layer.merge(NodeFileSystem.layer, NodePath.layer),
  Wasi.layer,
);
