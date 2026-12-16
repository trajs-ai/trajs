import { Context, Schema } from "effect";

import * as Internal from "#/internal/extension.ts";
import type { IndexByKey } from "#/internal/types.ts";
import * as Tool from "#/Tool.ts";
import * as ToolExtension from "#/ToolExtension.ts";
import * as Toolkit from "#/Toolkit.ts";

type ExtsByTag<Exts> = IndexByKey<Exts, "tag">;

export type ToolExtensionKit<Exts extends Record<string, ToolExtension.Any>> = Readonly<{
  exts: ExtsByTag<Exts>;
}>;

export const make = <Exts extends ReadonlyArray<ToolExtension.Any>>(...exts: Exts) => {
  const output: Record<string, ToolExtension.Any> = {};

  for (const ext of exts) {
    output[ext.tag] = ext;
  }

  // SAFETY: each extension is inserted under its own tag, the last one winning.
  return { exts: output } as ToolExtensionKit<ExtsByTag<Exts>>;
};

export const fromServices = <
  const Services extends ReadonlyArray<ToolExtension.Service<any, any, any, any, any, any>>,
>(
  ...services: Services
): ReturnType<typeof make<Internal.ExtensionsOf<Services>>> => {
  const exts = services.map((service) => Internal.extensionOf(service));

  // SAFETY: `Internal.extensionOf` returns the extension each service was created from.
  return make(...(exts as Internal.ExtensionsOf<Services>));
};

export type Any = ToolExtensionKit<Record<string, ToolExtension.Any>>;

export const empty = make();

export type Empty = typeof empty;

export type Requirements<Kit extends Any> = Kit extends Any
  ? {
      readonly [Tag in keyof Kit["exts"]]: ToolExtension.Ref<Kit["exts"][Tag]>;
    }[keyof Kit["exts"]]
  : never;

export const toContext = <Kit extends Any>(kit: Kit): Context.Context<Requirements<Kit>> =>
  Context.makeUnsafe<Requirements<Kit>>(
    new Map(
      Object.values(kit.exts).map((ext) => [
        Internal.serviceKey<ToolExtension.Ref<typeof ext>, typeof ext>("tool", ext).key,
        ext,
      ]),
    ),
  );

type Extensions = Readonly<Record<string, ToolExtension.Any>>;

type Merge<
  Records extends ReadonlyArray<Extensions>,
  Acc extends Extensions = {},
> = Records extends readonly [
  infer Head extends Extensions,
  ...infer Tail extends ReadonlyArray<Extensions>,
]
  ? Merge<Tail, Omit<Acc, keyof Head> & Head>
  : Acc;

type RecordsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: Kits[Index]["exts"];
};

export type Merged<Kits extends ReadonlyArray<Any>> = ToolExtensionKit<Merge<RecordsOf<Kits>>>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  const exts: Record<string, ToolExtension.Any> = {};

  for (const kit of kits) Object.assign(exts, kit.exts);

  // SAFETY: assignment visits the kits in order, so the last declaration of a tag wins.
  return { exts } as Merged<Kits>;
};

type ToolOf<Ext extends ToolExtension.Any> = ToolExtension.ToolOf<Ext>;

export type Tools<Kit extends Any> = {
  readonly [Tag in keyof Kit["exts"] as Kit["exts"][Tag]["id"]]: ToolOf<Kit["exts"][Tag]>;
};

const makeToolkit = <NativeTools extends Record<string, Tool.Any>>(
  tools: ReadonlyArray<Tool.Any>,
): Toolkit.Toolkit<NativeTools> =>
  // SAFETY: `Toolkit.make` keys every tool by its `name`, which is the `id` `NativeTools` keys by.
  Toolkit.make(...tools) as any;

export const toToolkit = <Kit extends Any>(kit: Kit): Toolkit.Toolkit<Tools<Kit>> => {
  const declared = new Map<string, string>();
  const tools: Array<Tool.Any> = [];

  for (const [tag, ext] of Object.entries(kit.exts)) {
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

export const toRepresentation = (kit: Any): ToolkitRepresentation =>
  Object.fromEntries(
    Object.entries(kit.exts).map(([tag, ext]) => [tag, ToolExtension.toRepresentation(ext)]),
  );

export const fromRepresentation = (
  representation: ToolkitRepresentation,
  options?: Tool.FromRepresentationOptions,
): Any => ({
  exts: Object.fromEntries(
    Object.entries(representation).map(([tag, ext]) => [
      tag,
      ToolExtension.fromRepresentation(ext, options),
    ]),
  ),
});
