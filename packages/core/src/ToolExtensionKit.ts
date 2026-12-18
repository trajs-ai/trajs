import { Context, Effect, Layer, Pipeable, Schema } from "effect";
import type * as Scope from "effect/Scope";

import * as Tool from "#/Tool.ts";
import * as ToolExtension from "#/ToolExtension.ts";
import * as Toolkit from "#/Toolkit.ts";

type Service = Context.Key<ToolExtension.Any, ToolExtension.Any> &
  ToolExtension.Any & {
    readonly layer: Layer.Layer<any>;
  };

export interface Any extends Pipeable.Pipeable {
  readonly exts: ReadonlyArray<Service>;
}

export interface ToolExtensionKit<Exts extends ReadonlyArray<Service>> extends Any {
  readonly exts: Exts;
  readonly toLayer: <
    Handlers extends Toolkit.HandlersFrom<Tools<ToolExtensionKit<Exts>>>,
    EX = never,
    RX = never,
  >(
    build: Handlers | Effect.Effect<Handlers, EX, RX>,
  ) => Layer.Layer<Tool.HandlersFor<Tools<ToolExtensionKit<Exts>>>, EX, Exclude<RX, Scope.Scope>>;
}

const makeKit = <Exts extends ReadonlyArray<Service>>(exts: Exts): ToolExtensionKit<Exts> => {
  const kit: ToolExtensionKit<Exts> = Object.assign(Object.create(Pipeable.Prototype), {
    exts,
    toLayer: <
      Handlers extends Toolkit.HandlersFrom<Tools<ToolExtensionKit<Exts>>>,
      EX = never,
      RX = never,
    >(
      build: Handlers | Effect.Effect<Handlers, EX, RX>,
    ): Layer.Layer<Tool.HandlersFor<Tools<ToolExtensionKit<Exts>>>, EX, Exclude<RX, Scope.Scope>> =>
      toToolkit(kit).toLayer(build),
  });

  return kit;
};

export const make = <const Services extends ReadonlyArray<Service>>(
  ...services: Services
): ToolExtensionKit<Services> => makeKit(services);

export const empty = make();

export type Empty = typeof empty;

type ExtensionOf<Kit extends Any> = Kit["exts"][number]["Identifier"];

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

type ToolOf<Ext extends ToolExtension.Any> = ToolExtension.ToolOf<Ext>;

export type Tools<Kit extends Any> = {
  readonly [Extension in ExtensionOf<Kit> as Extension["id"]]: ToolOf<Extension>;
};

const makeToolkit = <NativeTools extends Record<string, Tool.Any>>(
  tools: ReadonlyArray<Tool.Any>,
): Toolkit.Toolkit<NativeTools> =>
  // SAFETY: `Toolkit.make` keys every tool by its `name`, which is the `id` `NativeTools` keys by.
  Toolkit.make(...tools) as any;

const extensionsByTag = <Kit extends Any>(kit: Kit): Map<string, ToolExtension.Any> => {
  const byTag = new Map<string, ToolExtension.Any>();

  for (const extension of kit.exts) {
    byTag.set(extension.tag, extension);
  }

  return byTag;
};

export const toToolkit = <Kit extends Any>(kit: Kit): Toolkit.Toolkit<Tools<Kit>> => {
  const declared = new Map<string, string>();
  const tools: Array<Tool.Any> = [];

  for (const [tag, ext] of extensionsByTag(kit)) {
    const owner = declared.get(ext.id);

    if (owner !== undefined) {
      throw new Error(`Tool '${ext.id}' is declared by '${owner}' and '${tag}'`);
    }

    declared.set(ext.id, tag);
    tools.push(ToolExtension.toTool(ext));
  }

  return makeToolkit<Tools<Kit>>(tools);
};

export const ToolkitRepresentation = Schema.Record(Schema.String, ToolExtension.ToolRepresentation);

export type ToolkitRepresentation = Schema.Schema.Type<typeof ToolkitRepresentation>;

export const ToolkitRepresentationPatch = Schema.Record(
  Schema.String,
  Schema.NullOr(ToolExtension.ToolRepresentation),
);

export type ToolkitRepresentationPatch = Schema.Schema.Type<typeof ToolkitRepresentationPatch>;

export const toRepresentation = <Kit extends Any>(kit: Kit): ToolkitRepresentation => {
  const entries = Array.from(
    extensionsByTag(kit),
    ([tag, ext]) => [tag, ToolExtension.toRepresentation(ext)] as const,
  );

  return Object.fromEntries(entries);
};

export const fromRepresentation = (
  representation: ToolkitRepresentation,
  options?: Tool.FromRepresentationOptions,
): Any => {
  const services: ReadonlyArray<Service> = Object.entries(representation).map(([, ext]) =>
    ToolExtension.fromRepresentation(ext, options),
  );

  return makeKit(services);
};

type ExtsMerged<Kits extends ReadonlyArray<Any>> = Kits extends readonly [
  infer Head extends Any,
  ...infer Tail extends ReadonlyArray<Any>,
]
  ? readonly [...Head["exts"], ...ExtsMerged<Tail>]
  : readonly [];

export type Merged<Kits extends ReadonlyArray<Any>> = ToolExtensionKit<ExtsMerged<Kits>>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  const exts: ReadonlyArray<Service> = kits.flatMap((kit) => kit.exts);

  // SAFETY: `exts` holds every kit's services.
  return makeKit(exts as Merged<Kits>["exts"]);
};
