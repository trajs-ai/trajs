import { Data, Schema } from "effect";

export class ExtraExtensionMetadata extends Schema.Class<
  ExtraExtensionMetadata,
  { readonly brand: unique symbol }
>("ExtraExtensionMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export class ExtraExtension<
  Pkg extends string,
  Id extends string,
  Response extends Schema.Constraint = never,
  Session extends Schema.Constraint = never,
> extends Data.Class<{
  packageName: Pkg;
  id: Id;
  metadata?: ExtraExtensionMetadata;
  response?: Response;
  session?: Session;
}> {
  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }
}

export type Any = ExtraExtension<string, string, Schema.Constraint, Schema.Constraint>;
