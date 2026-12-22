import type { VersionedSchema } from "@trajs/utils";

import type * as ResponseExtension from "#/ResponseExtension.ts";

export type ResponseExtensionKit<Exts extends ReadonlyArray<ResponseExtension.Any>> = Readonly<{
  exts: Exts;
}>;

export type Any = ResponseExtensionKit<ReadonlyArray<ResponseExtension.Any>>;

type ExtensionSchemas<Extension extends ResponseExtension.Any> = NonNullable<
  Extension["response"][keyof Extension["response"]]
>;

type ExtensionDecodingServices<Extension extends ResponseExtension.Any> =
  ExtensionSchemas<Extension> extends infer Schema extends VersionedSchema.Any
    ? Schema["DecodingServices"]
    : never;

type ExtensionEncodingServices<Extension extends ResponseExtension.Any> =
  ExtensionSchemas<Extension> extends infer Schema extends VersionedSchema.Any
    ? Schema["EncodingServices"]
    : never;

export type DecodingServices<Kit extends Any> = ExtensionDecodingServices<Kit["exts"][number]>;

export type EncodingServices<Kit extends Any> = ExtensionEncodingServices<Kit["exts"][number]>;

export const make = <const Extensions extends ReadonlyArray<ResponseExtension.Any>>(
  ...extensions: Extensions
): ResponseExtensionKit<Extensions> => ({
  exts: extensions,
});

export const empty = make();

export type Empty = typeof empty;

type ExtsMerged<Kits extends ReadonlyArray<Any>> = Kits extends readonly [
  infer Head extends Any,
  ...infer Tail extends ReadonlyArray<Any>,
]
  ? readonly [...Head["exts"], ...ExtsMerged<Tail>]
  : readonly [];

export type Merged<Kits extends ReadonlyArray<Any>> = ResponseExtensionKit<ExtsMerged<Kits>>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  const exts: ReadonlyArray<ResponseExtension.Any> = kits.flatMap((kit) => kit.exts);

  // SAFETY: `exts` holds every kit's extensions.
  return { exts } as Merged<Kits>;
};
