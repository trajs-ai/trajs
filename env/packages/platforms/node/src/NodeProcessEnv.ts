import * as NodeChildProcessSpawner from "@effect/platform-node/NodeChildProcessSpawner";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { type ChildProcessSpawner, ProcessEnv } from "@trajs/env";
import { Layer } from "effect";

const host = Layer.merge(NodeFileSystem.layer, NodePath.layer);

export const layer: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner | ProcessEnv.ProcessEnv> =
  ProcessEnv.layerChildProcessSpawner.pipe(
    Layer.provideMerge(NodeChildProcessSpawner.layer),
    Layer.provide(host),
  );
