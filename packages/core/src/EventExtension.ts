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

export type Any = EventExtension<string, string, Schema.Constraint>;

export const UserInput = new EventExtension({
  packageName: "@trajs/core",
  id: "user-input",
  dataSchema: Empty,
});
