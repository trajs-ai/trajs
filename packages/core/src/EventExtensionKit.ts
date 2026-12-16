import { Context, Schema } from "effect";

import * as Event from "#/Event.ts";
import * as EventExtension from "#/EventExtension.ts";
import * as Internal from "#/internal/extension.ts";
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
  return { exts: output } as EventExtensionKit<ExtsByTagMerged<Exts>>;
};

export const core = makeScratch(Internal.extensionOf(EventExtension.UserInputService));

export type Core = typeof core;

export const make = <Exts extends ReadonlyArray<EventExtension.Any>>(...exts: Exts) => {
  // SAFETY: `makeScratch` holds the last extension per tag, and spreading it after
  // `core.exts` overrides the core ones.
  return { exts: { ...core.exts, ...makeScratch(...exts).exts } } as EventExtensionKit<
    ExtsByTagMerged<Exts, Core["exts"]>
  >;
};

export const fromServices = <
  const Services extends ReadonlyArray<EventExtension.Service<any, any, any>>,
>(
  ...services: Services
): ReturnType<typeof make<Internal.ExtensionsOf<Services>>> => {
  const exts = services.map((service) => Internal.extensionOf(service));

  // SAFETY: `Internal.extensionOf` returns the extension each service was created from.
  return make(...(exts as Internal.ExtensionsOf<Services>));
};

export type Any = EventExtensionKit<Record<string, EventExtension.Any>>;

export const empty = make();

export type Empty = typeof empty;

export type Requirements<Kit extends Any> = Kit extends Any
  ? {
      readonly [Tag in keyof Kit["exts"]]: EventExtension.Ref<Kit["exts"][Tag]>;
    }[keyof Kit["exts"]]
  : never;

export const toContext = <Kit extends Any>(kit: Kit): Context.Context<Requirements<Kit>> =>
  Context.makeUnsafe<Requirements<Kit>>(
    new Map(
      Object.values(kit.exts).map((ext) => [
        Internal.serviceKey<EventExtension.Ref<typeof ext>, typeof ext>("event", ext).key,
        ext,
      ]),
    ),
  );

type DataSchemas<Kit extends Any> = ValuesOf<Kit["exts"]>["dataSchema"];

export type DecodingServices<Kit extends Any> = DataSchemas<Kit>["DecodingServices"];

export type EncodingServices<Kit extends Any> = DataSchemas<Kit>["EncodingServices"];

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

  // SAFETY: every extension is a union member and `UnknownEvent` is the fallback, so the
  // schema's type is exactly `Events`; TypeScript cannot relate them while `Kit` is generic.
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
  // SAFETY: the core and every kit's extensions are inserted under their own tags below.
  const exts = {} as Record<string, EventExtension.Any>;

  Object.assign(exts, core.exts);

  for (const kit of kits) {
    Object.assign(exts, kit.exts);
  }

  // SAFETY: `exts` holds the core extensions plus one per tag in `Kits`, latest winning.
  return { exts } as Merged<Kits>;
};
