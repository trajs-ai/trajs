import { Schema } from "effect";

import type * as ExtraExtension from "#/ExtraExtension.ts";
import type * as ExtraExtensionKit from "#/ExtraExtensionKit.ts";

type Target = "response" | "session";

type Extensions = Readonly<Record<string, ExtraExtension.Any>>;

type Fields<Exts extends Extensions, Phase extends Target> = {
  readonly [
    Tag in keyof Exts as NonNullable<Exts[Tag][Phase]> extends never ? never : Tag
  ]: NonNullable<Exts[Tag][Phase]>;
};

export const fields = <Kit extends ExtraExtensionKit.Any, Phase extends Target>(
  kit: Kit,
  target: Phase,
): Schema.Struct<Fields<Kit["exts"], Phase>> => {
  const schemas: Record<string, Schema.Constraint> = {};

  for (const [tag, ext] of Object.entries(kit.exts)) {
    const schema = ext[target];

    if (schema !== undefined) schemas[tag] = schema;
  }

  // SAFETY: the struct contains exactly the schemas declared for this target, including their field modifiers.
  return Schema.Struct(schemas) as Schema.Struct<Fields<Kit["exts"], Phase>>;
};
