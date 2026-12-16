import { VersionedSchema } from "@trajs/utils";
import { Context, Layer, Schema } from "effect";

import * as Event from "#/Event.ts";
import { Empty } from "#/internal/schema.ts";

export class EventExtensionMetadata extends Schema.Class<
  EventExtensionMetadata,
  { readonly brand: unique symbol }
>("EventExtensionMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export type EventExtension<
  Pkg extends string,
  Id extends string,
  DataSchema extends VersionedSchema.Any,
> = Readonly<{
  tag: `${Pkg}/${Id}`;
  dataSchema: DataSchema;
  metadata: EventExtensionMetadata;
}>;

export type Any = EventExtension<string, string, VersionedSchema.Any>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  DataSchema extends VersionedSchema.Any,
>({
  packageName,
  id,
  name,
  description,
  dataSchema,
}: Readonly<{
  packageName: Pkg;
  id: Id;
  name?: string;
  description?: string;
  dataSchema: DataSchema;
}>) => {
  const Service = Context.Service<EventExtension<Pkg, Id, DataSchema>>(
    `${packageName}/${id}/EventExtension`,
  );

  const extension: EventExtension<Pkg, Id, DataSchema> = {
    tag: `${packageName}/${id}` as const,
    dataSchema,
    metadata: new EventExtensionMetadata({ name, description }),
  };

  const layer = Layer.succeed(Service, extension);
  const eventSchema = Event.Event(extension);

  return Object.assign(Service, extension, {
    layer,
    make: (...args: Parameters<typeof eventSchema.make>) => eventSchema.make(...args),
  });
};

export const UserInput = make({
  packageName: "@trajs/core",
  id: "user-input",
  dataSchema: Empty,
});
