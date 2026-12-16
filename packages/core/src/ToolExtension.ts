import { VersionedSchema } from "@trajs/utils";
import { Context, Layer, Schema } from "effect";

import * as Tool from "#/Tool.ts";

export type ToolExtension<
  Pkg extends string,
  Id extends string,
  Parameters extends VersionedSchema.Any,
  Success extends VersionedSchema.Any,
  Failure extends VersionedSchema.Any,
  Mode extends Tool.FailureMode = "error",
> = Readonly<{
  tag: `${Pkg}/${Id}`;
  packageName: Pkg;
  id: Id;
  description?: string;
  parameters: Parameters;
  success: Success;
  failure: Failure;
  failureMode: Mode;
}>;

export type Any = ToolExtension<
  string,
  string,
  VersionedSchema.Any,
  VersionedSchema.Any,
  VersionedSchema.Any,
  Tool.FailureMode
>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Parameters extends VersionedSchema.Any,
  Success extends VersionedSchema.Any,
  Failure extends VersionedSchema.Any,
  Mode extends Tool.FailureMode = "error",
>({
  packageName,
  id,
  description,
  parameters,
  success,
  failure,
  failureMode,
}: Readonly<{
  packageName: Pkg;
  id: Id;
  description?: string;
  parameters: Parameters;
  success: Success;
  failure: Failure;
  failureMode?: Mode;
}>) => {
  const Service = Context.Service<ToolExtension<Pkg, Id, Parameters, Success, Failure, Mode>>(
    `${packageName}/${id}/ToolExtension`,
  );

  const extension: ToolExtension<Pkg, Id, Parameters, Success, Failure, Mode> = {
    tag: `${packageName}/${id}` as const,
    packageName,
    id,
    description,
    parameters,
    success,
    failure,
    // SAFETY: an omitted `failureMode` leaves `Mode` at its "error" default.
    failureMode: (failureMode ?? "error") as Mode,
  };

  const layer = Layer.succeed(Service, extension);

  return Object.assign(Service, extension, { layer });
};

export const ToolRepresentation = Schema.Struct({
  packageName: Schema.String,
  ...Tool.ToolRepresentation.fields,
});

export type ToolRepresentation = Schema.Schema.Type<typeof ToolRepresentation>;

export type ToolOf<Ext extends Any> = Tool.Tool<
  Ext["id"],
  {
    readonly parameters: Ext["parameters"];
    readonly success: Ext["success"];
    readonly failure: Ext["failure"];
    readonly failureMode: Ext["failureMode"];
  }
>;

// A provider rejects `@trajs/core/search`, so a tool keeps only its `id` as its name.
export const toTool = <Ext extends Any>(ext: Ext): ToolOf<Ext> =>
  Tool.make(ext.id, {
    description: ext.description,
    parameters: ext.parameters,
    success: ext.success,
    failure: ext.failure,
    failureMode: ext.failureMode,
  });

export const toRepresentation = (ext: Any): ToolRepresentation => ({
  packageName: ext.packageName,
  ...Tool.toRepresentation(toTool(ext)),
});

// The representation keeps every version as a union member, so a rebuilt schema still decodes
// each version but no longer carries the `self` an authored versioned schema has.
const versioned = (schema: Schema.Top): Any["parameters"] =>
  // SAFETY: a versioned schema narrows the plain schema it is rebuilt from.
  schema as Any["parameters"];

export const fromRepresentation = (
  { packageName, ...representation }: ToolRepresentation,
  options?: Tool.FromRepresentationOptions,
) => {
  const { name, description, failureMode, parametersSchema, successSchema, failureSchema } =
    Tool.fromRepresentation(representation, options);

  return make({
    packageName,
    id: name,
    description,
    parameters: versioned(parametersSchema),
    success: versioned(successSchema),
    failure: versioned(failureSchema),
    failureMode,
  });
};
