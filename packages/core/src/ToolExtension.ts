import { VersionedSchema } from "@trajs/utils";
import { Data } from "effect";

import * as Tool from "#/Tool.ts";

export class ToolExtension<
  const Pkg extends string,
  const Id extends string,
  Parameters extends VersionedSchema.Any,
  Success extends VersionedSchema.Any,
  Failure extends VersionedSchema.Any,
  const Mode extends Tool.FailureMode = "error",
> extends Data.TaggedClass("ToolExtension") {
  readonly tag: `${Pkg}/${Id}`;
  readonly packageName: Pkg;
  readonly id: Id;
  readonly description?: string;
  readonly failureMode: Mode;
  readonly parameters: Parameters;
  readonly success: Success;
  readonly failure: Failure;

  constructor({
    packageName,
    id,
    description,
    failureMode,
    parameters,
    success,
    failure,
  }: Readonly<{
    packageName: Pkg;
    id: Id;
    description?: string;
    failureMode?: Mode;
    parameters: Parameters;
    success: Success;
    failure: Failure;
  }>) {
    super();

    this.tag = `${packageName}/${id}` as const;
    this.packageName = packageName;
    this.id = id;
    this.description = description;
    // SAFETY: `Mode` defaults to `"error"` when `failureMode` is omitted.
    this.failureMode = (failureMode ?? "error") as Mode;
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
  VersionedSchema.Any,
  Tool.FailureMode
>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Parameters extends VersionedSchema.Any,
  Success extends VersionedSchema.Any,
  Failure extends VersionedSchema.Any,
  const Mode extends Tool.FailureMode = "error",
>(options: {
  readonly packageName: Pkg;
  readonly id: Id;
  readonly description?: string;
  readonly failureMode?: Mode;
  readonly parameters: Parameters;
  readonly success: Success;
  readonly failure: Failure;
}): ToolExtension<Pkg, Id, Parameters, Success, Failure, Mode> => new ToolExtension(options);
