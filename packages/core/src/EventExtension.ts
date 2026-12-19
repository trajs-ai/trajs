import { VersionedSchema } from "@trajs/utils";
import { Pipeable, Schema } from "effect";

import * as Event from "#/Event.ts";
import { Empty } from "#/internal/schema.ts";

export class EventExtensionMetadata extends Schema.Class<
  EventExtensionMetadata,
  { readonly brand: unique symbol }
>("EventExtensionMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export class EventExtension<
  const Pkg extends string,
  const Id extends string,
  DataSchema extends VersionedSchema.Any,
>
  extends Pipeable.Class
{
  readonly kind = "EventExtension" as const;
  readonly tag: `${Pkg}/${Id}`;
  readonly dataSchema: DataSchema;
  readonly metadata: EventExtensionMetadata;
  readonly make: Event.EventSchema<EventExtension<Pkg, Id, DataSchema>>["make"];

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly name?: string;
    readonly description?: string;
    readonly dataSchema: DataSchema;
  }) {
    super();

    this.tag = `${options.packageName}/${options.id}` as const;
    this.dataSchema = options.dataSchema;
    this.metadata = new EventExtensionMetadata({
      name: options.name,
      description: options.description,
    });

    const schema = Event.Event(this);

    this.make = (...args) => schema.make(...args);
  }
}

export type Any = EventExtension<string, string, VersionedSchema.Any>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  DataSchema extends VersionedSchema.Any,
>(options: {
  readonly packageName: Pkg;
  readonly id: Id;
  readonly name?: string;
  readonly description?: string;
  readonly dataSchema: DataSchema;
}): EventExtension<Pkg, Id, DataSchema> => new EventExtension(options);

export const UserInput = make({
  packageName: "@trajs/core",
  id: "user-input",
  dataSchema: Empty,
});
