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

export type Event<Ext extends EventExtension.Any> = Ext extends EventExtension.Any
  ? {
      readonly _tag: Ext["tag"];
      readonly prompt?: EventPrompt;
      readonly patch?: Prompt.Patch;
      readonly data: Schema.Schema.Type<Ext["dataSchema"]>;
    }
  : never;

export interface EventEncoded {
  readonly _tag: string;
  readonly prompt?: EventPromptEncoded;
  readonly patch?: Prompt.PatchEncoded;
  readonly data: unknown;
}

type EventMakeInput<Ext extends EventExtension.Any> = {
  readonly _tag?: Ext["tag"];
  readonly prompt?: EventPrompt;
  readonly patch?: Prompt.Patch;
  readonly data: Ext["dataSchema"]["~type.make"];
};

export type EventSchema<Ext extends EventExtension.Any> = Ext extends EventExtension.Any
  ? Schema.Codec<
      Event<Ext>,
      EventEncoded,
      Ext["dataSchema"]["DecodingServices"],
      Ext["dataSchema"]["EncodingServices"]
    > & {
      readonly "~type.make.in": EventMakeInput<Ext>;
      readonly "~type.make": EventMakeInput<Ext>;
    }
  : never;

export const Event = <Ext extends EventExtension.Any>({ tag, dataSchema }: Ext): EventSchema<Ext> =>
  // SAFETY: `Event` describes `EventSchema`'s tagged shape; the cast only states distributivity.
  Schema.TaggedStruct(tag, {
    ...EventFields,
    data: dataSchema,
  }) as any;
