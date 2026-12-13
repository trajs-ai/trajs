import { VersionedSchema } from "@trajs/utils";
import { Data, Schema } from "effect";

import { Empty } from "#/internal/schema.ts";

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
    return `${this.packageName}/${this.id}`;
  }
}

export const make = <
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
}): EventExtension<Pkg, Id, DataSchema> =>
  new EventExtension({
    packageName,
    id,
    metadata: new EventExtensionMetadata({ name, description }),
    dataSchema: data,
  });

export type Any = EventExtension<string, string, VersionedSchema.Any>;

export { Empty };

export const UserInput = make({
  packageName: "@trajs/core",
  id: "user-input",
  data: Empty,
});
