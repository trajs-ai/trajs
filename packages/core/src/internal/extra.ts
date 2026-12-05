import { Schema } from "effect";

import type * as ExtraExt from "#/ExtraExt.ts";
import type * as ExtraExtkit from "#/ExtraExtkit.ts";

type Target = "response" | "session";

type Exts = Readonly<Record<string, ExtraExt.Any>>;

type Fields<E extends Exts, P extends Target> = {
  readonly [Tag in keyof E as NonNullable<E[Tag][P]> extends never ? never : Tag]: NonNullable<
    E[Tag][P]
  >;
};

type PartFields<K extends ExtraExtkit.Any, P extends Target> = {
  readonly extra: Schema.Struct<Fields<K["exts"], P>>;
};

export const partFields = <K extends ExtraExtkit.Any, P extends Target>(
  kit: K,
  target: P,
): PartFields<K, P> => {
  const fields: Record<string, Schema.Constraint> = {};

  for (const [tag, ext] of Object.entries(kit.exts)) {
    const schema = ext[target];

    if (schema !== undefined) fields[tag] = schema;
  }

  // SAFETY: the struct contains exactly the schemas declared for this target, including their field modifiers.
  return { extra: Schema.Struct(fields) } as PartFields<K, P>;
};
