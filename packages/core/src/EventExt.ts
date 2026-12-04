import { Data, Schema } from "effect";

import { Empty } from "#/internal/schema.ts";

export class Metadata extends Schema.Class<Metadata, { readonly brand: unique symbol }>("Metadata")(
  {
    name: Schema.optional(Schema.String),
    description: Schema.optional(Schema.String),
  },
) {}

export class EventExt<
  Pkg extends string,
  Id extends string,
  DataSchema extends Schema.Constraint,
> extends Data.Class<{
  packageName: Pkg;
  id: Id;
  metadata?: Metadata;
  dataSchema: DataSchema;
}> {
  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }
}

export type Any = EventExt<string, string, Schema.Constraint>;

export const UserInput = new EventExt({
  packageName: "@trajs/core",
  id: "user-input",
  dataSchema: Empty,
});
