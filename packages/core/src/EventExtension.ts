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

// FIXME: pinning `DataSchema` without passing `data` states `Empty` as that
// schema.
// SAFETY: a given `data` is the `DataSchema`; without one, `DataSchema` is its
// default, `Empty`.
export const make = <
  const Pkg extends string,
  const Id extends string,
  DataSchema extends VersionedSchema.Any = typeof Empty,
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
  readonly data?: DataSchema;
}): EventExtension<Pkg, Id, DataSchema> =>
  new EventExtension({
    packageName,
    id,
    metadata: new EventExtensionMetadata({ name, description }),
    dataSchema: (data ?? Empty) as DataSchema,
  });

export type Any = EventExtension<string, string, VersionedSchema.Any>;

export const UserInput = make({
  packageName: "@trajs/core",
  id: "user-input",
});
