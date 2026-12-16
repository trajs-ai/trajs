import { Context } from "effect";

import type * as ExtraExtension from "#/ExtraExtension.ts";
import * as Internal from "#/internal/extension.ts";

type Extensions = Readonly<Record<string, ExtraExtension.Any>>;

export interface ExtraExtensionKit<Exts extends Extensions> {
  readonly exts: Exts;
}

export type Any = ExtraExtensionKit<Extensions>;

type Merge<
  Records extends ReadonlyArray<Extensions>,
  Acc extends Extensions = {},
> = Records extends readonly [
  infer Head extends Extensions,
  ...infer Tail extends ReadonlyArray<Extensions>,
]
  ? Merge<Tail, Omit<Acc, keyof Head> & Head>
  : Acc;

type ByTag<Exts extends ReadonlyArray<ExtraExtension.Any>> = {
  [Index in keyof Exts]: { readonly [Tag in Exts[Index]["tag"]]: Exts[Index] };
};

export const make = <Exts extends ReadonlyArray<ExtraExtension.Any>>(
  ...extensions: Exts
): ExtraExtensionKit<Merge<ByTag<Exts>>> => {
  const exts = Object.fromEntries(extensions.map((ext) => [ext.tag, ext]));

  // SAFETY: each entry uses its declaration's tag, and `fromEntries` keeps the last one.
  return { exts: exts as Merge<ByTag<Exts>> };
};

export const fromServices = <
  const Services extends ReadonlyArray<ExtraExtension.Service<any, any, any, any>>,
>(
  ...services: Services
): ReturnType<typeof make<Internal.ExtensionsOf<Services>>> => {
  const exts = services.map((service) => Internal.extensionOf(service));

  // SAFETY: `Internal.extensionOf` returns the extension each service was created from.
  return make(...(exts as Internal.ExtensionsOf<Services>));
};

export const empty = make();

export type Empty = typeof empty;

export type Requirements<Kit extends Any> = Kit extends Any
  ? {
      readonly [Tag in keyof Kit["exts"]]: ExtraExtension.Ref<Kit["exts"][Tag]>;
    }[keyof Kit["exts"]]
  : never;

export const toContext = <Kit extends Any>(kit: Kit): Context.Context<Requirements<Kit>> =>
  Context.makeUnsafe<Requirements<Kit>>(
    new Map(
      Object.values(kit.exts).map((ext) => [
        Internal.serviceKey<ExtraExtension.Ref<typeof ext>, typeof ext>("extra", ext).key,
        ext,
      ]),
    ),
  );

type RecordsOf<Kits extends ReadonlyArray<Any>> = {
  [Index in keyof Kits]: Kits[Index]["exts"];
};

export type Merged<Kits extends ReadonlyArray<Any>> = ExtraExtensionKit<Merge<RecordsOf<Kits>>>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  const exts: Record<string, ExtraExtension.Any> = {};

  for (const kit of kits) Object.assign(exts, kit.exts);

  // SAFETY: assignment visits the kits in order, so the last declaration of a tag wins.
  return { exts: exts as Merge<RecordsOf<Kits>> };
};
