import { ToolExtension, ToolExtensionKit } from "@trajs/core";
import * as ToolPlugin from "@trajs/harness/ToolPlugin";
import * as ToolRuntime from "@trajs/harness/ToolRuntime";
import { VersionedSchema } from "@trajs/utils";
import { Schema } from "effect";

import * as CodemodeFileSystemEnv from "#/CodemodeFileSystemEnv.ts";
import * as CodemodeProcessEnv from "#/CodemodeProcessEnv.ts";

const packageName = "@trajs/harness-codemode";

const CodemodeParameters = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  script: Schema.String,
}).pipe(VersionedSchema.make);

const CodemodeSuccess = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  stdout: Schema.String,
  stderr: Schema.String,
}).pipe(VersionedSchema.make);

const CodemodeFailure = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  stdout: Schema.String,
  stderr: Schema.String,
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

export const plugin = ToolPlugin.make(packageName, "codemode", codemodeKit, {
  dependencies: [
    CodemodeProcessEnv.CodemodeProcessEnv,
    CodemodeFileSystemEnv.CodemodeFileSystemEnv,
  ],
});

export const runtime = ToolRuntime.make(plugin, packageName, "codemode");
