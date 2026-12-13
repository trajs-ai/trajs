import * as NodeChildProcessSpawner from "@effect/platform-node/NodeChildProcessSpawner";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { ProcessEnv } from "@trajs/env";
import { Layer } from "effect";

// A spawner validates a working directory through the file system and resolves
// it through the path service, so the layer carries both.
const host = Layer.merge(NodeFileSystem.layer, NodePath.layer);

export const layer: Layer.Layer<ProcessEnv.Process> = ProcessEnv.layer.pipe(
  Layer.provide(NodeChildProcessSpawner.layer),
  Layer.provide(host),
);
