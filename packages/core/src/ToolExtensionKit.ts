import { Schema } from "effect";

import type { IndexByKey } from "#/internal/types.ts";
import * as Tool from "#/Tool.ts";
import * as ToolExtension from "#/ToolExtension.ts";

export interface Any {
  readonly exts: Record<string, ToolExtension.Any>;
}

export interface ToolExtensionKit<Exts extends Record<string, ToolExtension.Any>> extends Any {
  readonly exts: Exts;
}

const extsByTag = <Exts extends ReadonlyArray<ToolExtension.Any>>(
  ...exts: Exts
): IndexByKey<Exts, "tag"> =>
  // SAFETY: every extension is keyed by its tag.
  Object.fromEntries(exts.map((ext) => [ext.tag, ext] as const)) as IndexByKey<Exts, "tag">;

const makeKit = <Exts extends Record<string, ToolExtension.Any>>(
  exts: Exts,
): ToolExtensionKit<Exts> => ({ exts });

export const make = <const Services extends ReadonlyArray<ToolExtension.Any>>(
  ...services: Services
): ToolExtensionKit<IndexByKey<Services, "tag">> => makeKit(extsByTag(...services));

export const empty = make();

export type Empty = typeof empty;

export const ToolkitRepresentation = Schema.Record(Schema.String, ToolExtension.ToolRepresentation);

export type ToolkitRepresentation = Schema.Schema.Type<typeof ToolkitRepresentation>;

export const ToolkitRepresentationPatch = Schema.Record(
  Schema.String,
  Schema.NullOr(ToolExtension.ToolRepresentation),
);

export type ToolkitRepresentationPatch = Schema.Schema.Type<typeof ToolkitRepresentationPatch>;

export const toRepresentation = <Kit extends Any>(kit: Kit): ToolkitRepresentation => {
  const entries = Object.values(kit.exts).map(
    (ext) => [ext.tag, ToolExtension.toRepresentation(ext)] as const,
  );

  return Object.fromEntries(entries);
};

export const fromRepresentation = (
  representation: ToolkitRepresentation,
  options?: Tool.FromRepresentationOptions,
): Any =>
  make(
    ...Object.values(representation).map((ext) => ToolExtension.fromRepresentation(ext, options)),
  );

type MergeRecords<U> = {
  readonly [Key in Extract<U extends unknown ? keyof U : never, string>]: Extract<
    U extends Record<Key, infer Value> ? Value : never,
    ToolExtension.Any
  >;
};

export type Merged<Kits extends ReadonlyArray<Any>> = ToolExtensionKit<
  IndexByKey<MergeRecords<Kits[number]["exts"]>, "tag">
>;

export const merge = <Kits extends ReadonlyArray<Any>>(...kits: Kits): Merged<Kits> => {
  const exts: Record<string, ToolExtension.Any> = {};

  for (const kit of kits) {
    Object.assign(exts, kit.exts);
  }

  // SAFETY: `exts` holds every kit's extensions.
  return makeKit(exts as Merged<Kits>["exts"]);
};
