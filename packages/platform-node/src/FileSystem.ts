import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import type { FileSystem, Layer } from "effect";

export const layer: Layer.Layer<FileSystem.FileSystem> = NodeFileSystem.layer;
