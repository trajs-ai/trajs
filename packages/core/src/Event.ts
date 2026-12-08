import { Schema } from "effect";

import * as EventExt from "#/EventExt.ts";
import { Message, Patch, type PatchEncoded } from "#/Prompt.ts";

export const EventPrompt = Schema.Struct({
  content: Schema.Array(Message),
  modelId: Schema.optional(Schema.String),
});

export type EventPrompt = Schema.Schema.Type<typeof EventPrompt>;

export type EventPromptEncoded = Schema.Codec.Encoded<typeof EventPrompt>;

export const UnknownEvent = Schema.Struct({
  _tag: Schema.String,
  prompt: Schema.optional(EventPrompt),
  patch: Schema.optional(Patch),
  data: Schema.Unknown,
});

export type UnknownEvent = Schema.Schema.Type<typeof UnknownEvent>;

export type UnknownEventEncoded = Schema.Codec.Encoded<typeof UnknownEvent>;

// Distributes over a union of extensions: the `extends` check raises one member
// per extension, so every event keeps its own tag and data.
export type Event<Ext extends EventExt.Any> = Ext extends EventExt.Any
  ? {
      readonly _tag: Ext["tag"];
      readonly prompt?: EventPrompt;
      readonly patch?: Patch;
      readonly data: Schema.Schema.Type<Ext["dataSchema"]>;
    }
  : never;

export interface EventEncoded {
  readonly _tag: string;
  readonly prompt?: EventPromptEncoded;
  readonly patch?: PatchEncoded;
  readonly data: unknown;
}

// Distributes over a union of extensions, so every event keeps its own tag and data.
export type EventSchema<Ext extends EventExt.Any> = Ext extends EventExt.Any
  ? Schema.Codec<Event<Ext>, EventEncoded>
  : never;

export const Event = <Ext extends EventExt.Any>({ tag, dataSchema }: Ext): EventSchema<Ext> =>
  // SAFETY: `Event` describes exactly `EventSchema`'s tagged shape; the cast
  // only states the distributivity over the extension union that `Schema` cannot.
  Schema.TaggedStruct(tag, {
    prompt: Schema.optional(EventPrompt),
    patch: Schema.optional(Patch),
    data: dataSchema,
  }) as any;
