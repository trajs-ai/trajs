import { Effect, Schema, SchemaGetter } from "effect";

import type * as ExtraExtension from "#/ExtraExtension.ts";
import type * as ExtraExtensionKit from "#/ExtraExtensionKit.ts";

type Target = "response" | "session";

type ExtensionOf<Kit extends ExtraExtensionKit.Any> = Kit["exts"][number]["Identifier"];

type Fields<Kit extends ExtraExtensionKit.Any, Phase extends Target> = {
  readonly [
    Extension in ExtensionOf<Kit> as `${string}/${string}` extends Extension["tag"]
      ? never
      : NonNullable<Extension[Phase]> extends never
        ? never
        : Extension["tag"]
  ]: Schema.optional<NonNullable<Extension[Phase]>>;
};

const undeclared = Schema.Unknown.pipe(
  Schema.encode({ decode: SchemaGetter.passthrough(), encode: SchemaGetter.omit() }),
);

const rest = Schema.Record(Schema.String, undeclared);

type FieldSchema<
  Kit extends ExtraExtensionKit.Any,
  Phase extends Target,
> = Schema.withConstructorDefault<
  Schema.StructWithRest<Schema.Struct<Fields<Kit, Phase>>, readonly [typeof rest]>
>;

export function fields<Kit extends ExtraExtensionKit.Any, Phase extends Target>(
  kit: Kit,
  target: Phase,
): FieldSchema<Kit, Phase>;
export function fields(kit: ExtraExtensionKit.Any, target: Target) {
  const byTag = new Map<string, ExtraExtension.Any>();

  for (const extension of kit.exts) {
    byTag.set(extension.tag, extension);
  }

  const schemas: Record<string, Schema.Struct.Fields[string]> = {};

  for (const [tag, extension] of byTag) {
    const schema = extension[target];

    if (schema !== undefined) schemas[tag] = Schema.optional(schema);
  }

  return Schema.StructWithRest(Schema.Struct(schemas), [rest]).pipe(
    Schema.withConstructorDefault(Effect.sync(() => ({}))),
  );
}
