import { VersionedSchema } from "@trajs/utils";
import { Pipeable, Schema } from "effect";

import * as Tool from "#/Tool.ts";

export class ToolExtension<
  const Pkg extends string,
  const Id extends string,
  Parameters extends VersionedSchema.Any,
  Success extends VersionedSchema.Any,
  Failure extends VersionedSchema.Any,
  Mode extends Tool.FailureMode = "error",
>
  extends Pipeable.Class
{
  readonly kind = "ToolExtension" as const;
  readonly tag: `${Pkg}/${Id}`;
  readonly packageName: Pkg;
  readonly id: Id;
  readonly description?: string;
  readonly parameters: Parameters;
  readonly success: Success;
  readonly failure: Failure;
  readonly failureMode: Mode;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly description?: string;
    readonly parameters: Parameters;
    readonly success: Success;
    readonly failure: Failure;
    readonly failureMode?: Mode;
  }) {
    super();

    this.tag = `${options.packageName}/${options.id}` as const;
    this.packageName = options.packageName;
    this.id = options.id;
    this.description = options.description;
    this.parameters = options.parameters;
    this.success = options.success;
    this.failure = options.failure;
    // SAFETY: an omitted `failureMode` leaves `Mode` at its "error" default.
    this.failureMode = (options.failureMode ?? "error") as Mode;
  }
}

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
>(options: {
  readonly packageName: Pkg;
  readonly id: Id;
  readonly description?: string;
  readonly parameters: Parameters;
  readonly success: Success;
  readonly failure: Failure;
  readonly failureMode?: Mode;
}): ToolExtension<Pkg, Id, Parameters, Success, Failure, Mode> => new ToolExtension(options);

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
