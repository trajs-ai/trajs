import { Schema } from "effect";

import * as Event from "#/Event.ts";
import * as EventExtension from "#/EventExtension.ts";
import type { ValuesOf } from "#/internal/types.ts";
import * as Undeclared from "#/internal/unknown.ts";

export type EventExtensionKit<Exts extends Record<string, EventExtension.Any>> = Readonly<{
  exts: Exts;
}>;

export type ExtensionsOf<Kit> = Kit extends EventExtensionKit<infer Exts> ? Exts : never;

export type ExtensionTagsOf<Kit> = keyof ExtensionsOf<Kit>;

type MergeExt<
  Acc extends Record<string, EventExtension.Any>,
  Ext extends EventExtension.Any,
> = Omit<Acc, Ext["tag"]> & { [Tag in Ext["tag"]]: Ext };

type ExtsByTagMerged<
  Exts extends ReadonlyArray<EventExtension.Any>,
  Acc extends Record<string, EventExtension.Any> = {},
> = Exts extends readonly [
  infer Head extends EventExtension.Any,
  ...infer Tail extends ReadonlyArray<EventExtension.Any>,
]
  ? ExtsByTagMerged<Tail, MergeExt<Acc, Head>>
  : Acc;

export const makeScratch = <Exts extends ReadonlyArray<EventExtension.Any>>(...exts: Exts) => {
  const output: Record<string, EventExtension.Any> = {};

  for (const ext of exts) {
    output[ext.tag] = ext;
  }

  // SAFETY: `output` holds the last extension of every tag in `Exts`.
  // `ExtsByTagMerged` reads the extensions given as that record.
  return { exts: output } as EventExtensionKit<ExtsByTagMerged<Exts>>;
};

export const core = makeScratch(EventExtension.UserInput);

export type Core = typeof core;

export const make = <Exts extends ReadonlyArray<EventExtension.Any>>(...exts: Exts) => {
  // SAFETY: `makeScratch` holds the last extension of every tag in `Exts`, and
  // spreading it after `core.exts` makes it override the core extensions.
  // `ExtsByTagMerged` reads the extensions given as that record.
  return { exts: { ...core.exts, ...makeScratch(...exts).exts } } as EventExtensionKit<
    ExtsByTagMerged<Exts, Core["exts"]>
  >;
};

export type Any = EventExtensionKit<Record<string, EventExtension.Any>>;

export const empty = make();

export type Empty = typeof empty;

type DataSchemas<Kit extends Any> = ValuesOf<Kit["exts"]>["dataSchema"];

// `UnknownEvent` needs no services, so the extensions state them all.
export type DecodingServices<Kit extends Any> = DataSchemas<Kit>["DecodingServices"];

export type EncodingServices<Kit extends Any> = DataSchemas<Kit>["EncodingServices"];

// Every event the kit can carry, one per extension plus the unknown fallback.
export type Events<Kit extends Any> = Event.Event<ValuesOf<Kit["exts"]>> | Event.UnknownEvent;

export const Events = <Kit extends Any>(
  kit: Kit,
): Schema.Codec<
  Events<Kit>,
  Event.EventEncoded | Event.UnknownEventEncoded,
  DecodingServices<Kit>,
  EncodingServices<Kit>
> => {
  const unknown = Undeclared.undeclared(Event.UnknownEvent, Object.keys(kit.exts), "Event");

  // SAFETY: every extension of the kit becomes one member of the union, and
  // `UnknownEvent` is the fallback member, so the schema's type is exactly the
  // union `Events` names. TypeScript leaves the union's own `Type` unresolved
  // while `Kit` is generic, so it cannot relate the two.
  return Schema.Union([
    ...Object.values(kit.exts).map((ext) => Event.Event(ext)),
    unknown,
  ]) as Schema.Codec<
    Events<Kit>,
    Event.EventEncoded | Event.UnknownEventEncoded,
    DecodingServices<Kit>,
    EncodingServices<Kit>
  >;
};

type ExtsMerged<
  Kits extends ReadonlyArray<Any>,
  Acc extends Record<string, EventExtension.Any> = Core["exts"],
> = Kits extends readonly [infer Head extends Any, ...infer Tail extends ReadonlyArray<Any>]
  ? ExtsMerged<Tail, Omit<Acc, keyof Head["exts"]> & Head["exts"]>
  : Acc;

export type Merged<Kits extends ReadonlyArray<Any>> = EventExtensionKit<ExtsMerged<Kits>>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  // SAFETY: the core extensions and every extension of every kit are inserted
  // under their own tags below, so the record holds one extension per tag the
  // kits name.
  const exts = {} as Record<string, EventExtension.Any>;

  Object.assign(exts, core.exts);

  for (const kit of kits) {
    Object.assign(exts, kit.exts);
  }

  // SAFETY: `exts` holds the core extensions and one extension per tag in `Kits`.
  // Where several kits name one tag, the latest kit keeps its extension.
  // `ExtsMerged` reads the kits as that record.
  return { exts } as Merged<Kits>;
};
