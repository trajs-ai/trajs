import { Data, Schema } from "effect";

export class Metadata extends Schema.Class<Metadata, { readonly brand: unique symbol }>("Metadata")(
  {
    name: Schema.optional(Schema.String),
    description: Schema.optional(Schema.String),
  },
) {}

export class MetricExt<
  Pkg extends string,
  Id extends string,
  Success extends Schema.Struct.Fields,
  Failure extends Schema.Struct.Fields,
> extends Data.Class<{
  packageName: Pkg;
  id: Id;
  metadata?: Metadata;
  successFields: Success;
  failureFields: Failure;
}> {
  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }
}

export type Any = MetricExt<string, string, Schema.Struct.Fields, Schema.Struct.Fields>;
