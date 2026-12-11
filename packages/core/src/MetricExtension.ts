import { Data, Schema } from "effect";

export class MetricExtensionMetadata extends Schema.Class<
  MetricExtensionMetadata,
  { readonly brand: unique symbol }
>("MetricExtensionMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export class MetricExtension<
  Pkg extends string,
  Id extends string,
  Success extends Schema.Struct.Fields,
  Failure extends Schema.Struct.Fields,
> extends Data.Class<{
  packageName: Pkg;
  id: Id;
  metadata?: MetricExtensionMetadata;
  successFields: Success;
  failureFields: Failure;
}> {
  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }
}

// SAFETY: an empty field map is a field map, so it stands in for any `Success`
// or `Failure` the caller leaves out.
export const make = <
  Pkg extends string,
  Id extends string,
  Success extends Schema.Struct.Fields = {},
  Failure extends Schema.Struct.Fields = {},
>({
  packageName,
  id,
  name,
  description,
  success: successFields = {} as Success,
  failure: failureFields = {} as Failure,
}: {
  readonly packageName: Pkg;
  readonly id: Id;
  readonly name?: string;
  readonly description?: string;
  readonly success?: Success;
  readonly failure?: Failure;
}): MetricExtension<Pkg, Id, Success, Failure> =>
  new MetricExtension({
    packageName,
    id,
    metadata: new MetricExtensionMetadata({ name, description }),
    successFields,
    failureFields,
  });

export type Any = MetricExtension<string, string, Schema.Struct.Fields, Schema.Struct.Fields>;
