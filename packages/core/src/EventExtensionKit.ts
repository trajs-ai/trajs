import { Context, Layer, Schema } from "effect";

import * as Event from "#/Event.ts";
import * as EventExtension from "#/EventExtension.ts";

type Service = Context.Key<EventExtension.Any, EventExtension.Any> &
  EventExtension.Any & {
    readonly layer: Layer.Layer<any>;
  };

export type EventExtensionKit<Exts extends ReadonlyArray<Service>> = Readonly<{
  exts: Exts;
}>;

export type Any = EventExtensionKit<ReadonlyArray<Service>>;

type ExtensionOf<Kit extends Any> = Kit["exts"][number]["Identifier"];

const userInput = EventExtension.UserInput;

export const core: EventExtensionKit<readonly [typeof userInput]> = {
  exts: [userInput],
};

export type Core = typeof core;

export const make = <const Services extends ReadonlyArray<Service>>(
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

export type ExtensionOfTag<Kit extends Any, Tag extends Tags<Kit>> = Extract<
  ExtensionOf<Kit>,
  { readonly tag: Tag }
> &
  EventExtension.Any;

export type Requirements<Kit extends Any> = ExtensionOf<Kit>;

export const toContext = <Kit extends Any>(kit: Kit): Layer.Layer<Requirements<Kit>> => {
  const [first, ...rest] = kit.exts;

  if (first === undefined) {
    // SAFETY: an empty kit has no requirements, so `Layer.empty` fits any `Requirements<Kit>`.
    return Layer.empty as Layer.Layer<Requirements<Kit>>;
  }

  const layers: [Layer.Layer<any>, ...Array<Layer.Layer<any>>] = [
    first.layer,
    ...rest.map((service) => service.layer),
  ];

  // SAFETY: the merged layer provides exactly the identifier of every service in `kit`.
  return Layer.mergeAll(...layers) as Layer.Layer<Requirements<Kit>>;
};

type DataSchemas<Kit extends Any> = ExtensionOf<Kit>["dataSchema"];

export type DecodingServices<Kit extends Any> = DataSchemas<Kit>["DecodingServices"];

export type EncodingServices<Kit extends Any> = DataSchemas<Kit>["EncodingServices"];

export type Events<Kit extends Any> = Event.Event<ExtensionOf<Kit>> | Event.UnknownEvent;

export const Events = <Kit extends Any>(
  kit: Kit,
): Schema.Codec<
  Events<Kit>,
  Event.EventEncoded | Event.UnknownEventEncoded,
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
    ...Array.from(byTag.values(), (extension) => Event.Event(extension)),
    Event.UnknownEvent,
  ]) as Schema.Codec<
    Events<Kit>,
    Event.EventEncoded | Event.UnknownEventEncoded,
    DecodingServices<Kit>,
    EncodingServices<Kit>
  >;
};

type ExtsWithoutUserInput<Exts extends ReadonlyArray<Service>> = Exts extends readonly [
  typeof userInput,
  ...infer Rest extends ReadonlyArray<Service>,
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
  const exts: ReadonlyArray<Service> = [
    userInput,
    ...kits.flatMap((kit) => kit.exts.filter((service) => service !== userInput)),
  ];

  // SAFETY: `exts` holds the core service plus every kit's services.
  return { exts } as Merged<Kits>;
};
