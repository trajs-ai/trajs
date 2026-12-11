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

export const make = <
  Pkg extends string,
  Id extends string,
  Response extends Schema.Constraint = never,
  Session extends Schema.Constraint = never,
>({
  packageName,
  id,
  name,
  description,
  response,
  session,
}: {
  readonly packageName: Pkg;
  readonly id: Id;
  readonly name?: string;
  readonly description?: string;
  readonly response?: Response;
  readonly session?: Session;
}): ExtraExtension<Pkg, Id, Response, Session> =>
  new ExtraExtension({
    packageName,
    id,
    metadata: new ExtraExtensionMetadata({ name, description }),
    response,
    session,
  });

export type Any = ExtraExtension<string, string, Schema.Constraint, Schema.Constraint>;
