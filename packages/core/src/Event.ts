import { Schema } from "effect";

import * as EventExt from "#/EventExt.ts";
import { Empty } from "#/internal/schema.ts";
import * as Prompt from "#/Prompt.ts";

export const UnknownEvent = Schema.TaggedStruct("Unknown", {
  prompt: Schema.optional(Prompt.Prompt),
  patch: Schema.optional(Prompt.Patch),
  data: Empty,
});

export type UnknownEvent = Schema.Schema.Type<typeof UnknownEvent>;

// Distributes over a union of extensions: the `extends` check raises one member
// per extension, so every event keeps its own tag and data.
export type Event<Ext extends EventExt.Any> = Ext extends EventExt.Any
  ? {
      readonly _tag: Ext["tag"];
      readonly prompt?: Prompt.Prompt;
      readonly patch?: Prompt.Patch;
      readonly data: Schema.Schema.Type<Ext["dataSchema"]>;
    }
  : never;

export interface EventEncoded {
  readonly _tag: string;
  readonly prompt?: Prompt.PromptEncoded;
  readonly patch?: Schema.Codec.Encoded<typeof Prompt.Patch>;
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
    prompt: Schema.optional(Prompt.Prompt),
    patch: Schema.optional(Prompt.Patch),
    data: dataSchema,
  }) as any;
