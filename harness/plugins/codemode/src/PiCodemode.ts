import { ToolExtension, ToolExtensionKit } from "@trajs/core";
import * as ToolPlugin from "@trajs/harness/ToolPlugin";
import * as ToolRuntime from "@trajs/harness/ToolRuntime";
import { VersionedSchema } from "@trajs/utils";
import { Schema } from "effect";

const packageName = "@trajs/harness-codemode";

const TextContent = Schema.Struct({
  type: Schema.tag("text"),
  text: Schema.String,
});

const ImageContent = Schema.Struct({
  type: Schema.tag("image"),
  data: Schema.String,
  mimeType: Schema.String,
});

const Content = Schema.Union([TextContent, ImageContent]);

const CodemodeParameters = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  code: Schema.String,
}).pipe(VersionedSchema.make);

const CodemodeSuccess = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  content: Schema.Array(Content),
}).pipe(VersionedSchema.make);

const CodemodeFailure = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  content: Schema.Array(Content),
}).pipe(VersionedSchema.make);

const Codemode = ToolExtension.make({
  packageName,
  id: "codemode",
  description: "Run JavaScript that calls other tools.",
  parameters: CodemodeParameters,
  success: CodemodeSuccess,
  failure: CodemodeFailure,
  failureMode: "return",
});

export const codemodeKit = ToolExtensionKit.make(Codemode);

export const plugin = ToolPlugin.make(packageName, "codemode", codemodeKit);

export const runtime = ToolRuntime.make(plugin, packageName, "codemode");
