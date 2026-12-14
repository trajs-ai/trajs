import { Effect, Schema, SchemaGetter, type Types } from "effect";

import type * as ExtraExtensionKit from "#/ExtraExtensionKit.ts";

type Target = "response" | "session";

type Fields<Exts extends ExtraExtensionKit.Any["exts"], Phase extends Target> = {
  readonly [
    Tag in Types.RequiredKeys<Exts> & string as NonNullable<Exts[Tag][Phase]> extends never
      ? never
      : Tag
  ]: Schema.optional<NonNullable<Exts[Tag][Phase]>>;
};

// The file format holds only declared tags, so undeclared tags never reach disk.
const undeclared = Schema.Unknown.pipe(
  Schema.encode({ decode: SchemaGetter.passthrough(), encode: SchemaGetter.omit() }),
);

const rest = Schema.Record(Schema.String, undeclared);

export function fields<Kit extends ExtraExtensionKit.Any, Phase extends Target>(
  kit: Kit,
  target: Phase,
): Schema.withConstructorDefault<
  Schema.StructWithRest<Schema.Struct<Fields<Kit["exts"], Phase>>, readonly [typeof rest]>
>;
export function fields(kit: ExtraExtensionKit.Any, target: Target) {
  const schemas: Record<string, Schema.Struct.Fields[string]> = {};

  for (const [tag, ext] of Object.entries(kit.exts)) {
    const schema = ext[target];

    if (schema !== undefined) schemas[tag] = Schema.optional(schema);
  }

  return Schema.StructWithRest(Schema.Struct(schemas), [rest]).pipe(
    Schema.withConstructorDefault(Effect.sync(() => ({}))),
  );
}
