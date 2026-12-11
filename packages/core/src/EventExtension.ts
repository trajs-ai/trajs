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
  DataSchema extends Schema.Constraint,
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

// SAFETY: `Empty` stands in for the data schema of an event that declares none,
// and an empty struct is a schema, so the default holds for any `DataSchema`.
export const make = <
  Pkg extends string,
  Id extends string,
  DataSchema extends Schema.Constraint = typeof Empty,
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

export type Any = EventExtension<string, string, Schema.Constraint>;

export const UserInput = make({
  packageName: "@trajs/core",
  id: "user-input",
});
