import { Schema } from "effect";

import * as Tool from "#/Tool.ts";
import * as ToolExtension from "#/ToolExtension.ts";

export interface Any {
  readonly exts: ReadonlyArray<ToolExtension.Any>;
}

export interface ToolExtensionKit<Exts extends ReadonlyArray<ToolExtension.Any>> extends Any {
  readonly exts: Exts;
}

const makeKit = <Exts extends ReadonlyArray<ToolExtension.Any>>(
  exts: Exts,
): ToolExtensionKit<Exts> => ({ exts });

export const make = <const Services extends ReadonlyArray<ToolExtension.Any>>(
  ...services: Services
): ToolExtensionKit<Services> => makeKit(services);

export const empty = make();

export type Empty = typeof empty;

const extensionsByTag = <Kit extends Any>(kit: Kit): Map<string, ToolExtension.Any> => {
  const byTag = new Map<string, ToolExtension.Any>();

  for (const extension of kit.exts) {
    byTag.set(extension.tag, extension);
  }

  return byTag;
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
