import { VersionedSchema } from "@trajs/utils";
import { Data, Schema } from "effect";

import { Empty } from "#/internal/schema.ts";
import * as Prompt from "#/Prompt.ts";

export class EventExtensionMetadata extends Schema.TaggedClass<
  EventExtensionMetadata,
  { readonly brand: unique symbol }
>()("EventExtensionMetadata", {
  packageName: Schema.String,
  id: Schema.String,
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export class EventExtension<
  const Pkg extends string,
  const Id extends string,
  DataSchema extends VersionedSchema.Any,
> extends Data.TaggedClass("EventExtension") {
  readonly tag: `${Pkg}/${Id}`;
  readonly dataSchema: DataSchema;
  readonly metadata: EventExtensionMetadata;

  readonly event: Schema.Codec<
    Event<EventExtension<Pkg, Id, DataSchema>>,
    EventEncoded,
    DataSchema["DecodingServices"],
    DataSchema["EncodingServices"]
  >;

  constructor({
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
  }>) {
    super();

    this.tag = `${packageName}/${id}` as const;
    this.dataSchema = dataSchema;
    this.metadata = new EventExtensionMetadata({ packageName, id, name, description });

    this.event = Event<EventExtension<Pkg, Id, DataSchema>>(this);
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

export type EventPrompt = Readonly<{
  content: ReadonlyArray<Prompt.Message>;
  modelId?: string;
}>;

export type EventPromptEncoded = Readonly<{
  content: Prompt.MessageEncoded | ReadonlyArray<Prompt.MessageEncoded>;
  modelId?: string;
}>;

export const EventPrompt: Schema.Struct<{
  readonly content: Schema.$Array<typeof Prompt.Message>;
  readonly modelId: Schema.optional<Schema.String>;
}> = Schema.Struct({
  content: Schema.Array(Prompt.Message),
  modelId: Schema.optional(Schema.String),
}).annotate({ identifier: "EventPrompt" }) satisfies Schema.Codec<EventPrompt, EventPromptEncoded>;

const EventFields = {
  prompt: Schema.optional(EventPrompt),
  patch: Schema.optional(Prompt.Patch),
};

export type UnknownEvent = Readonly<{
  _tag: string;
  prompt?: EventPrompt;
  patch?: Prompt.Patch;
}>;

export type UnknownEventEncoded = Readonly<{
  _tag: string;
  prompt?: EventPromptEncoded;
  patch?: Prompt.PatchEncoded;
}>;

export const UnknownEvent: Schema.Struct<
  {
    readonly _tag: Schema.String;
  } & typeof EventFields
> = Schema.Struct({
  _tag: Schema.String,
  ...EventFields,
}).annotate({ identifier: "UnknownEvent" }) satisfies Schema.Codec<
  UnknownEvent,
  UnknownEventEncoded
>;

export type Event<Ext extends Any> = Readonly<{
  _tag: Ext["tag"];
  prompt?: EventPrompt;
  patch?: Prompt.Patch;
  data: Ext["dataSchema"]["Type"];
}>;

export type EventEncoded = Readonly<{
  _tag: string;
  prompt?: EventPromptEncoded;
  patch?: Prompt.PatchEncoded;
  data: VersionedSchema.Any["Encoded"];
}>;

export const Event = <Ext extends Any>(
  ext: Ext,
): Schema.Codec<
  Event<Ext>,
  EventEncoded,
  Ext["dataSchema"]["DecodingServices"],
  Ext["dataSchema"]["EncodingServices"]
> =>
  Schema.TaggedStruct(ext.tag, {
    ...EventFields,
    data: ext.dataSchema,
  }).annotate({ identifier: "Event" }) satisfies Schema.Codec<
    Event<Ext>,
    EventEncoded,
    Ext["dataSchema"]["DecodingServices"],
    Ext["dataSchema"]["EncodingServices"]
  >;

export const UserInput = make({
  packageName: "@trajs/core",
  id: "user-input",
  dataSchema: Empty,
});
