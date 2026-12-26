import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { FileHandleEnv, FileSystemEnv } from "@trajs/env";
import { Layer } from "effect";

export const layerFileSystem: Layer.Layer<FileSystemEnv.FileSystemEnv> = FileSystemEnv.layer.pipe(
  Layer.provide(NodeFileSystem.layer),
);

export const layerFileHandle: Layer.Layer<FileHandleEnv.FileHandleEnv> = FileHandleEnv.layer.pipe(
  Layer.provide(NodeFileSystem.layer),
);

export const layer: Layer.Layer<FileSystemEnv.FileSystemEnv | FileHandleEnv.FileHandleEnv> =
  Layer.merge(FileSystemEnv.layer, FileHandleEnv.layer).pipe(Layer.provide(NodeFileSystem.layer));
