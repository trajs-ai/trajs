import { Schema } from "effect";

import type * as EventExtension from "#/EventExtension.ts";
import * as Prompt from "#/Prompt.ts";

export const EventPrompt = Schema.Struct({
  content: Schema.Array(Prompt.Message),
  modelId: Schema.optional(Schema.String),
});

export type EventPrompt = Schema.Schema.Type<typeof EventPrompt>;

export type EventPromptEncoded = Schema.Codec.Encoded<typeof EventPrompt>;

const EventFields = {
  prompt: Schema.optional(EventPrompt),
  patch: Schema.optional(Prompt.Patch),
};

export const UnknownEvent = Schema.Struct({
  _tag: Schema.String,
  ...EventFields,
});

export type UnknownEvent = Schema.Schema.Type<typeof UnknownEvent>;

export type UnknownEventEncoded = Schema.Codec.Encoded<typeof UnknownEvent>;

export type EventEncoded = Schema.Codec.Encoded<EventSchema<EventExtension.Any>>;

export type EventSchema<Ext extends EventExtension.Any> = Schema.TaggedStruct<
  Ext["tag"],
  typeof EventFields & { readonly data: Ext["dataSchema"] }
>;

export type Event<Ext extends EventExtension.Any> = Ext extends EventExtension.Any
  ? Schema.Schema.Type<EventSchema<Ext>>
  : never;

export const Event = <Ext extends EventExtension.Any>({ tag, dataSchema }: Ext): EventSchema<Ext> =>
  Schema.TaggedStruct(tag, {
    ...EventFields,
    data: dataSchema,
  });
