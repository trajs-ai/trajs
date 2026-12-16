import { VersionedSchema } from "@trajs/utils";
import { Context, Data, Layer, Schema } from "effect";

import * as Internal from "#/internal/extension.ts";

declare const RefTypeId: unique symbol;

export interface Ref<Ext> {
  readonly [RefTypeId]: Ext;
}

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
  Response extends VersionedSchema.Any = never,
  Session extends VersionedSchema.Any = never,
> extends Data.Class<{
  packageName: Pkg;
  id: Id;
  metadata?: ExtraExtensionMetadata;
  response?: Response;
  session?: Session;
}> {
  get tag(): `${Pkg}/${Id}` {
    return Internal.tagOf(this);
  }
}

export type Service<
  Pkg extends string,
  Id extends string,
  Response extends VersionedSchema.Any = never,
  Session extends VersionedSchema.Any = never,
> = Context.Service<
  Ref<ExtraExtension<Pkg, Id, Response, Session>>,
  ExtraExtension<Pkg, Id, Response, Session>
> & {
  readonly layer: Layer.Layer<Ref<ExtraExtension<Pkg, Id, Response, Session>>>;
  readonly tag: `${Pkg}/${Id}`;
};

export const makeService = <
  const Pkg extends string,
  const Id extends string,
  Response extends VersionedSchema.Any = never,
  Session extends VersionedSchema.Any = never,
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
}): Service<Pkg, Id, Response, Session> => {
  const ext = new ExtraExtension({
    packageName,
    id,
    metadata: new ExtraExtensionMetadata({ name, description }),
    response,
    session,
  });

  return Internal.service<Ref<typeof ext>, typeof ext>("extra", ext);
};

export type Any = ExtraExtension<string, string, VersionedSchema.Any, VersionedSchema.Any>;
