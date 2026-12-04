import { Schema } from "effect";

import * as Event from "#/Event.ts";
import * as EventExt from "#/EventExt.ts";
import type { ValuesOf } from "#/internal/types.ts";

export type EventExtkit<Exts extends Record<string, EventExt.Any>> = Readonly<{
  exts: Exts;
}>;

export type ExtsOf<K> = K extends EventExtkit<infer Exts> ? Exts : never;

export type ExtTagsOf<K> = keyof ExtsOf<K>;

type MergeExt<Acc extends Record<string, EventExt.Any>, Ext extends EventExt.Any> = Omit<
  Acc,
  Ext["tag"]
> & { [K in Ext["tag"]]: Ext };

type ExtsByTagMerged<
  Exts extends ReadonlyArray<EventExt.Any>,
  Acc extends Record<string, EventExt.Any> = {},
> = Exts extends readonly [
  infer Head extends EventExt.Any,
  ...infer Tail extends ReadonlyArray<EventExt.Any>,
]
  ? ExtsByTagMerged<Tail, MergeExt<Acc, Head>>
  : Acc;

export const makeScratch = <Exts extends ReadonlyArray<EventExt.Any>>(...exts: Exts) => {
  const output: Record<string, EventExt.Any> = {};

  for (const ext of exts) {
    output[ext.tag] = ext;
  }

  // SAFETY: `output` holds the last extension of every tag in `Exts`.
  // `ExtsByTagMerged` reads the extensions given as that record.
  return { exts: output } as EventExtkit<ExtsByTagMerged<Exts>>;
};

export const core = makeScratch(EventExt.UserInput);

export type Core = typeof core;

export const make = <Exts extends ReadonlyArray<EventExt.Any>>(...exts: Exts) => {
  // SAFETY: `makeScratch` holds the last extension of every tag in `Exts`, and
  // spreading it after `core.exts` makes it override the core extensions.
  // `ExtsByTagMerged` reads the extensions given as that record.
  return { exts: { ...core.exts, ...makeScratch(...exts).exts } } as EventExtkit<
    ExtsByTagMerged<Exts, Core["exts"]>
  >;
};

export type Any = EventExtkit<Record<string, EventExt.Any>>;

export const empty = make();

export type Empty = typeof empty;

type EventSchemaUnion<K extends Any> = Schema.Union<
  readonly (Event.EventSchema<ValuesOf<K["exts"]>> | typeof Event.UnknownEvent)[]
>;

export type DecodingServices<K extends Any> = EventSchemaUnion<K>["DecodingServices"];

export type EncodingServices<K extends Any> = EventSchemaUnion<K>["EncodingServices"];

// Every event the kit can carry, one per extension plus the unknown fallback.
export type Events<K extends Any> = Event.Event<ValuesOf<K["exts"]>> | Event.UnknownEvent;

export type EventsEncoded<K extends Any> = EventSchemaUnion<K>["Encoded"];

export const Events = <K extends Any>(
  kit: K,
): Schema.Codec<Events<K>, EventsEncoded<K>, DecodingServices<K>, EncodingServices<K>> =>
  // SAFETY: every extension of the kit becomes one member of the union, and
  // `UnknownEvent` is the fallback member, so the schema's type is exactly the
  // union `Events` names. TypeScript leaves the union's own `Type` unresolved
  // while `K` is generic, so it cannot relate the two.
  Schema.Union([
    ...Object.values(kit.exts).map((ext) => Event.Event(ext)),
    Event.UnknownEvent,
  ]) as Schema.Codec<Events<K>, EventsEncoded<K>, DecodingServices<K>, EncodingServices<K>>;

type ExtsMerged<
  Ks extends ReadonlyArray<Any>,
  Acc extends Record<string, EventExt.Any> = Core["exts"],
> = Ks extends readonly [infer Head extends Any, ...infer Tail extends ReadonlyArray<Any>]
  ? ExtsMerged<Tail, Omit<Acc, keyof Head["exts"]> & Head["exts"]>
  : Acc;

export type Merged<Ks extends ReadonlyArray<Any>> = EventExtkit<ExtsMerged<Ks>>;

export const merge = <Ks extends ReadonlyArray<Any>>(...kits: Ks): Merged<Ks> => {
  // SAFETY: the core extensions and every extension of every kit are inserted
  // under their own tags below, so the record holds one extension per tag the
  // kits name.
  const exts = {} as Record<string, EventExt.Any>;

  Object.assign(exts, core.exts);

  for (const kit of kits) {
    Object.assign(exts, kit.exts);
  }

  // SAFETY: `exts` holds the core extensions and one extension per tag in `Ks`.
  // Where several kits name one tag, the latest kit keeps its extension.
  // `ExtsMerged` reads the kits as that record.
  return { exts } as Merged<Ks>;
};
