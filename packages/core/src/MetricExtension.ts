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

export type Any = MetricExtension<string, string, Schema.Struct.Fields, Schema.Struct.Fields>;
