import { VersionedSchema } from "@trajs/utils";
import { Data, Schema, SchemaRepresentation } from "effect";

import * as Tool from "#/Tool.ts";

export class ToolExtension<
  const Pkg extends string,
  const Id extends string,
  Parameters extends VersionedSchema.Any,
  Success extends VersionedSchema.Any,
  Failure extends VersionedSchema.Any,
> extends Data.TaggedClass("ToolExtension") {
  readonly tag: `${Pkg}/${Id}`;
  readonly packageName: Pkg;
  readonly id: Id;
  readonly description?: string;
  readonly parameters: Parameters;
  readonly success: Success;
  readonly failure: Failure;

  constructor({
    packageName,
    id,
    description,
    parameters,
    success,
    failure,
  }: Readonly<{
    packageName: Pkg;
    id: Id;
    description?: string;
    parameters: Parameters;
    success: Success;
    failure: Failure;
  }>) {
    super();

    this.tag = `${packageName}/${id}` as const;
    this.packageName = packageName;
    this.id = id;
    this.description = description;
    this.parameters = parameters;
    this.success = success;
    this.failure = failure;
  }
}

export type Any = ToolExtension<
  string,
  string,
  VersionedSchema.Any,
  VersionedSchema.Any,
  VersionedSchema.Any
>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Parameters extends VersionedSchema.Any,
  Success extends VersionedSchema.Any,
  Failure extends VersionedSchema.Any,
>(options: {
  readonly packageName: Pkg;
  readonly id: Id;
  readonly description?: string;
  readonly parameters: Parameters;
  readonly success: Success;
  readonly failure: Failure;
}): ToolExtension<Pkg, Id, Parameters, Success, Failure> => new ToolExtension(options);

export const ToolRepresentation = Schema.Struct({
  packageName: Schema.String,
  ...Tool.ToolRepresentation.fields,
});

export type ToolRepresentation = Schema.Schema.Type<typeof ToolRepresentation>;

const toJson = (schema: Schema.Top): Schema.Json =>
  SchemaRepresentation.toJson(SchemaRepresentation.toRepresentation(schema.ast));

export const toRepresentation = (ext: Any): ToolRepresentation => ({
  packageName: ext.packageName,
  name: ext.id,
  description: ext.description,
  failureMode: "error",
  execution: undefined,
  parameters: toJson(ext.parameters),
  success: toJson(ext.success),
  failure: toJson(ext.failure),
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
  const { name, description, parametersSchema, successSchema, failureSchema } =
    Tool.fromRepresentation(representation, options);

  return make({
    packageName,
    id: name,
    description,
    parameters: versioned(parametersSchema),
    success: versioned(successSchema),
    failure: versioned(failureSchema),
  });
};
