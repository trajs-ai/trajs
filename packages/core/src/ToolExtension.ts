import { VersionedSchema } from "@trajs/utils";
import { Context, Data, Layer, Schema } from "effect";

import * as Internal from "#/internal/extension.ts";
import * as Tool from "#/Tool.ts";

declare const RefTypeId: unique symbol;

export interface Ref<Ext> {
  readonly [RefTypeId]: Ext;
}

export class ToolExtension<
  Pkg extends string,
  Id extends string,
  Parameters extends VersionedSchema.Any,
  Success extends VersionedSchema.Any,
  Failure extends VersionedSchema.Any,
  Mode extends Tool.FailureMode = "error",
> extends Data.Class<{
  packageName: Pkg;
  id: Id;
  description?: string;
  parameters: Parameters;
  success: Success;
  failure: Failure;
  failureMode: Mode;
}> {
  get tag(): `${Pkg}/${Id}` {
    return Internal.tagOf(this);
  }
}

export type Service<
  Pkg extends string,
  Id extends string,
  Parameters extends VersionedSchema.Any,
  Success extends VersionedSchema.Any,
  Failure extends VersionedSchema.Any,
  Mode extends Tool.FailureMode = "error",
> = Context.Service<
  Ref<ToolExtension<Pkg, Id, Parameters, Success, Failure, Mode>>,
  ToolExtension<Pkg, Id, Parameters, Success, Failure, Mode>
> & {
  readonly layer: Layer.Layer<Ref<ToolExtension<Pkg, Id, Parameters, Success, Failure, Mode>>>;
  readonly tag: `${Pkg}/${Id}`;
};

export const makeService = <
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
}: {
  readonly packageName: Pkg;
  readonly id: Id;
  readonly description?: string;
  readonly parameters: Parameters;
  readonly success: Success;
  readonly failure: Failure;
  readonly failureMode?: Mode;
}): Service<Pkg, Id, Parameters, Success, Failure, Mode> => {
  // SAFETY: an omitted `failureMode` leaves `Mode` at its "error" default.
  const ext = new ToolExtension({
    packageName,
    id,
    description,
    parameters,
    success,
    failure,
    failureMode: (failureMode ?? "error") as Mode,
  });

  return Internal.service<Ref<typeof ext>, typeof ext>("tool", ext);
};

export type Any = ToolExtension<
  string,
  string,
  VersionedSchema.Any,
  VersionedSchema.Any,
  VersionedSchema.Any,
  Tool.FailureMode
>;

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
): Any => {
  const { name, description, failureMode, parametersSchema, successSchema, failureSchema } =
    Tool.fromRepresentation(representation, options);

  return new ToolExtension({
    packageName,
    id: name,
    description,
    parameters: versioned(parametersSchema),
    success: versioned(successSchema),
    failure: versioned(failureSchema),
    failureMode,
  });
};
