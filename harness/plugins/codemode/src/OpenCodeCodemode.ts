import { ToolExtension, ToolExtensionKit } from "@trajs/core";
import * as ToolPlugin from "@trajs/harness/ToolPlugin";
import * as ToolRuntime from "@trajs/harness/ToolRuntime";
import { VersionedSchema } from "@trajs/utils";
import { Schema } from "effect";

const packageName = "@trajs/harness-codemode";

const ExecuteCall = Schema.Struct({
  tool: Schema.String,
  status: Schema.Literals(["running", "completed", "error", "interrupted"]),
  input: Schema.optional(Schema.Record(Schema.String, Schema.Json)),
});

const ExecuteFile = Schema.Struct({
  data: Schema.String,
  mime: Schema.String,
  name: Schema.optional(Schema.String),
});

const ExecuteParameters = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  code: Schema.String,
}).pipe(VersionedSchema.make);

const ExecuteSuccess = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  output: Schema.String,
  toolCalls: Schema.Array(ExecuteCall),
  files: Schema.Array(ExecuteFile),
}).pipe(VersionedSchema.make);

const ExecuteFailure = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  output: Schema.String,
  toolCalls: Schema.Array(ExecuteCall),
  files: Schema.Array(ExecuteFile),
  error: Schema.Literal(true),
}).pipe(VersionedSchema.make);

const Execute = ToolExtension.make({
  packageName,
  id: "execute",
  description: "Run JavaScript that calls other tools.",
  parameters: ExecuteParameters,
  success: ExecuteSuccess,
  failure: ExecuteFailure,
  failureMode: "return",
});

export const executeKit = ToolExtensionKit.make(Execute);

export const plugin = ToolPlugin.make(packageName, "execute", executeKit);

export const runtime = ToolRuntime.make(plugin, packageName, "execute");
