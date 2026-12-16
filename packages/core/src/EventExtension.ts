import { VersionedSchema } from "@trajs/utils";
import { Context, Data, Layer, Schema } from "effect";

import * as Internal from "#/internal/extension.ts";
import { Empty } from "#/internal/schema.ts";

declare const RefTypeId: unique symbol;

export interface Ref<Ext> {
  readonly [RefTypeId]: Ext;
}

export class EventExtensionMetadata extends Schema.Class<
  EventExtensionMetadata,
  { readonly brand: unique symbol }
>("EventExtensionMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export class EventExtension<
  Pkg extends string,
  Id extends string,
  DataSchema extends VersionedSchema.Any,
> extends Data.Class<{
  packageName: Pkg;
  id: Id;
  metadata?: EventExtensionMetadata;
  dataSchema: DataSchema;
}> {
  get tag(): `${Pkg}/${Id}` {
    return Internal.tagOf(this);
  }

  make(data: DataSchema["~type.make.in"]) {
    return { _tag: this.tag, data: this.dataSchema.make(data) } as const;
  }
}

export type Service<
  Pkg extends string,
  Id extends string,
  DataSchema extends VersionedSchema.Any,
> = Context.Service<
  Ref<EventExtension<Pkg, Id, DataSchema>>,
  EventExtension<Pkg, Id, DataSchema>
> & {
  readonly layer: Layer.Layer<Ref<EventExtension<Pkg, Id, DataSchema>>>;
  readonly tag: `${Pkg}/${Id}`;
};

export const makeService = <
  const Pkg extends string,
  const Id extends string,
  DataSchema extends VersionedSchema.Any,
>({
  packageName,
  id,
  name,
  description,
  data,
}: {
  readonly packageName: Pkg;
  readonly id: Id;
  readonly name?: string;
  readonly description?: string;
  readonly data: DataSchema;
}): Service<Pkg, Id, DataSchema> => {
  const ext = new EventExtension({
    packageName,
    id,
    metadata: new EventExtensionMetadata({ name, description }),
    dataSchema: data,
  });

  return Internal.service<Ref<typeof ext>, typeof ext>("event", ext);
};

export type Any = EventExtension<string, string, VersionedSchema.Any>;

export { Empty };

export const UserInputService = makeService({
  packageName: "@trajs/core",
  id: "user-input",
  data: Empty,
});
