import { Data, Schema } from "effect";

export class ExtraExtMetadata extends Schema.Class<
  ExtraExtMetadata,
  { readonly brand: unique symbol }
>("ExtraExtMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export class ExtraExt<
  Pkg extends string,
  Id extends string,
  Response extends Schema.Constraint = never,
  Session extends Schema.Constraint = never,
> extends Data.Class<{
  packageName: Pkg;
  id: Id;
  metadata?: ExtraExtMetadata;
  response?: Response;
  session?: Session;
}> {
  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }
}

export type Any = ExtraExt<string, string, Schema.Constraint, Schema.Constraint>;
