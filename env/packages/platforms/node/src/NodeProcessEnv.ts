import * as NodeChildProcessSpawner from "@effect/platform-node/NodeChildProcessSpawner";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { ProcessEnv } from "@trajs/env";
import { Layer } from "effect";

const host = Layer.merge(NodeFileSystem.layer, NodePath.layer);

export const layer: Layer.Layer<ProcessEnv.ProcessEnv> = ProcessEnv.layer.pipe(
  Layer.provide(NodeChildProcessSpawner.layer),
  Layer.provide(host),
);
