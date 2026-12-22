import { Schema } from "effect";

import * as EventExtension from "#/EventExtension.ts";

export type EventExtensionKit<Exts extends ReadonlyArray<EventExtension.Any>> = Readonly<{
  exts: Exts;
}>;

export type Any = EventExtensionKit<ReadonlyArray<EventExtension.Any>>;

type ExtensionOf<Kit extends Any> = Kit["exts"][number];

const userInput = EventExtension.UserInput;

export const core: EventExtensionKit<readonly [typeof userInput]> = {
  exts: [userInput],
};

export type Core = typeof core;

export const make = <const Services extends ReadonlyArray<EventExtension.Any>>(
  ...services: Services
): EventExtensionKit<readonly [typeof userInput, ...Services]> => ({
  exts: [userInput, ...services],
});

export const empty = make();

export type Empty = typeof empty;

export type Extensions<Kit extends Any> = {
  readonly [Extension in ExtensionOf<Kit> as Extension["tag"]]: Extension;
};

export type Tags<Kit extends Any> = keyof Extensions<Kit>;

export type ExtensionOfTag<Kit extends Any, Tag extends Tags<Kit>> = Extensions<Kit>[Tag] &
  EventExtension.Any;

type DataSchemas<Kit extends Any> = ExtensionOf<Kit>["dataSchema"];

export type DecodingServices<Kit extends Any> = DataSchemas<Kit>["DecodingServices"];

export type EncodingServices<Kit extends Any> = DataSchemas<Kit>["EncodingServices"];

type EventsFor<Ext extends EventExtension.Any> = Ext extends EventExtension.Any
  ? EventExtension.Event<Ext>
  : never;

export type Events<Kit extends Any> = EventsFor<ExtensionOf<Kit>> | EventExtension.UnknownEvent;

export const Events = <Kit extends Any>(
  kit: Kit,
): Schema.Codec<
  Events<Kit>,
  EventExtension.EventEncoded | EventExtension.UnknownEventEncoded,
  DecodingServices<Kit>,
  EncodingServices<Kit>
> => {
  const byTag = new Map<string, EventExtension.Any>();

  for (const extension of kit.exts) {
    byTag.set(extension.tag, extension);
  }

  // SAFETY: every extension is a union member and `UnknownEvent` is the fallback, so the
  // schema's type is exactly `Events`; TypeScript cannot relate them while `Kit` is generic.
  return Schema.Union([
    ...Array.from(byTag.values(), (extension) => EventExtension.Event(extension)),
    EventExtension.UnknownEvent,
  ]) as Schema.Codec<
    Events<Kit>,
    EventExtension.EventEncoded | EventExtension.UnknownEventEncoded,
    DecodingServices<Kit>,
    EncodingServices<Kit>
  >;
};

type ExtsWithoutUserInput<Exts extends ReadonlyArray<EventExtension.Any>> = Exts extends readonly [
  typeof userInput,
  ...infer Rest extends ReadonlyArray<EventExtension.Any>,
]
  ? Rest
  : Exts;

type ExtsMerged<Kits extends ReadonlyArray<Any>> = Kits extends readonly [
  infer Head extends Any,
  ...infer Tail extends ReadonlyArray<Any>,
]
  ? readonly [...ExtsWithoutUserInput<Head["exts"]>, ...ExtsMerged<Tail>]
  : readonly [];

export type Merged<Kits extends ReadonlyArray<Any>> = EventExtensionKit<
  readonly [typeof userInput, ...ExtsMerged<Kits>]
>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  const exts: ReadonlyArray<EventExtension.Any> = [
    userInput,
    ...kits.flatMap((kit) => kit.exts.filter((extension) => extension !== userInput)),
  ];

  // SAFETY: `exts` holds the core extension plus every kit's extensions.
  return { exts } as Merged<Kits>;
};
