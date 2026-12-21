import { Context, Effect, Layer, Pipeable, Schema } from "effect";
import type * as Scope from "effect/Scope";

import * as Tool from "#/Tool.ts";
import * as ToolExtension from "#/ToolExtension.ts";
import * as Toolkit from "#/Toolkit.ts";

export interface Any extends Pipeable.Pipeable {
  readonly exts: ReadonlyArray<ToolExtension.Any>;
}

export interface ToolExtensionKit<Exts extends ReadonlyArray<ToolExtension.Any>> extends Any {
  readonly exts: Exts;
  readonly toLayer: <
    Handlers extends Toolkit.HandlersFrom<Tools<ToolExtensionKit<Exts>>>,
    EX = never,
    RX = never,
  >(
    build: Handlers | Effect.Effect<Handlers, EX, RX>,
  ) => Layer.Layer<Tool.HandlersFor<Tools<ToolExtensionKit<Exts>>>, EX, Exclude<RX, Scope.Scope>>;
}

const makeKit = <Exts extends ReadonlyArray<ToolExtension.Any>>(
  exts: Exts,
): ToolExtensionKit<Exts> => {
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

export const make = <const Services extends ReadonlyArray<ToolExtension.Any>>(
  ...services: Services
): ToolExtensionKit<Services> => makeKit(services);

export const empty = make();

export type Empty = typeof empty;

type ExtensionOf<Kit extends Any> = Kit["exts"][number];

type ToolOf<Ext extends ToolExtension.Any> = ToolExtension.ToolOf<Ext>;

type ToolWithDependencies<T extends Tool.Any, Deps extends ReadonlyArray<Context.Key<any, any>>> =
  T extends Tool.Tool<infer Name, infer Config, infer Requirements, infer ExecutionMode>
    ? Tool.Tool<
        Name,
        Config,
        Requirements | Context.Service.Identifier<Deps[number]>,
        ExecutionMode
      >
    : never;

export type Tools<
  Kit extends Any,
  Deps extends ReadonlyArray<Context.Key<any, any>> = readonly [],
> = {
  readonly [Extension in ExtensionOf<Kit> as Extension["id"]]: ToolWithDependencies<
    ToolOf<Extension>,
    Deps
  >;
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

export function toToolkit<Kit extends Any>(kit: Kit): Toolkit.Toolkit<Tools<Kit>>;
export function toToolkit<Kit extends Any, Deps extends ReadonlyArray<Context.Key<any, any>>>(
  kit: Kit,
  dependencies: Deps,
): Toolkit.Toolkit<Tools<Kit, Deps>>;
export function toToolkit(
  kit: Any,
  dependencies: ReadonlyArray<Context.Key<any, any>> = [],
): Toolkit.Toolkit<any> {
  const declared = new Map<string, string>();
  const tools: Array<Tool.Any> = [];

  for (const [tag, ext] of extensionsByTag(kit)) {
    const owner = declared.get(ext.id);

    if (owner !== undefined) {
      throw new Error(`Tool '${ext.id}' is declared by '${owner}' and '${tag}'`);
    }

    declared.set(ext.id, tag);
    tools.push(
      dependencies.reduce<Tool.Any>(
        (tool, dependency) => tool.addDependency(dependency),
        ToolExtension.toTool(ext),
      ),
    );
  }

  return makeToolkit(tools);
}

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
  const extensions: ReadonlyArray<ToolExtension.Any> = Object.entries(representation).map(
    ([, ext]) => ToolExtension.fromRepresentation(ext, options),
  );

  return makeKit(extensions);
};

type ExtsMerged<Kits extends ReadonlyArray<Any>> = Kits extends readonly [
  infer Head extends Any,
  ...infer Tail extends ReadonlyArray<Any>,
]
  ? readonly [...Head["exts"], ...ExtsMerged<Tail>]
  : readonly [];

export type Merged<Kits extends ReadonlyArray<Any>> = ToolExtensionKit<ExtsMerged<Kits>>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  const exts: ReadonlyArray<ToolExtension.Any> = kits.flatMap((kit) => kit.exts);

  // SAFETY: `exts` holds every kit's extensions.
  return makeKit(exts as Merged<Kits>["exts"]);
};
