import { Schema } from "effect";

import * as EventExtension from "#/EventExtension.ts";
import type { IndexByKey } from "#/internal/types.ts";

export type EventExtensionKit<Exts extends Record<string, EventExtension.Any>> = Readonly<{
  exts: Exts;
}>;

export type FromArray<Exts extends ReadonlyArray<EventExtension.Any>> = EventExtensionKit<
  IndexByKey<readonly [typeof userInput, ...Exts], "tag">
>;

export type Any = EventExtensionKit<Record<string, EventExtension.Any>>;

type ExtensionsOf<Kit extends Any> = Kit["exts"][keyof Kit["exts"]];

const userInput = EventExtension.UserInput;

const coreExts = {
  [userInput.tag]: userInput,
} as const;

export const core: EventExtensionKit<typeof coreExts> = {
  exts: coreExts,
};

export type Core = typeof core;

const extsByTag = <Exts extends ReadonlyArray<EventExtension.Any>>(
  ...exts: Exts
): IndexByKey<Exts, "tag"> =>
  // SAFETY: every extension is keyed by its tag.
  Object.fromEntries(exts.map((ext) => [ext.tag, ext] as const)) as IndexByKey<Exts, "tag">;

export const make = <const Exts extends ReadonlyArray<EventExtension.Any>>(
  ...exts: Exts
): FromArray<Exts> => ({
  exts: extsByTag(userInput, ...exts),
});

export const empty = make();

export type Empty = typeof empty;

export type Tags<Kit extends Any> = keyof Kit["exts"];

export type ExtensionOfTag<Kit extends Any, Tag extends Tags<Kit>> = Kit["exts"][Tag] &
  EventExtension.Any;

type DataSchemas<Kit extends Any> = ExtensionsOf<Kit>["dataSchema"];

export type DecodingServices<Kit extends Any> = DataSchemas<Kit>["DecodingServices"];

export type EncodingServices<Kit extends Any> = DataSchemas<Kit>["EncodingServices"];

export type Events<Kit extends Any> =
  | EventExtension.Event<ExtensionsOf<Kit>>
  | EventExtension.UnknownEvent;

export type AnyEvents = Events<Any>;

export type EventsEncoded = EventExtension.EventEncoded | EventExtension.UnknownEventEncoded;

export const Events = <Kit extends Any>(
  kit: Kit,
): Schema.Codec<Events<Kit>, EventsEncoded, DecodingServices<Kit>, EncodingServices<Kit>> => {
  // SAFETY: every extension is a union member and `UnknownEvent` is the fallback, so the
  // schema's type is exactly `Events`; TypeScript cannot relate them while `Kit` is generic.
  return Schema.Union([
    ...Object.values(kit.exts).map((ext) => EventExtension.Event(ext)),
    EventExtension.UnknownEvent,
  ]) as Schema.Codec<Events<Kit>, EventsEncoded, DecodingServices<Kit>, EncodingServices<Kit>>;
};

type MergeRecords<U> = {
  readonly [Key in Extract<U extends unknown ? keyof U : never, string>]: Extract<
    U extends Record<Key, infer Value> ? Value : never,
    EventExtension.Any
  >;
};

export type Merged<Kits extends ReadonlyArray<Any>> = EventExtensionKit<
  IndexByKey<MergeRecords<Core["exts"] | Kits[number]["exts"]>, "tag">
>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  const exts: Record<string, EventExtension.Any> = {};
  Object.assign(exts, coreExts);

  for (const kit of kits) {
    Object.assign(exts, kit.exts);
  }

  // SAFETY: `exts` holds the core extension plus every kit's extensions.
  return { exts } as Merged<Kits>;
};
