/**
 * Plugin declarations for data attached to Response and Session parts.
 * {@link ExtraExt} uses one tag for both parts.
 *
 * @stability stable
 */
import { Data, Schema } from "effect";

/**
 * Optional descriptive information shared by extension declarations.
 *
 * @stability stable
 * @category models
 */
export class Metadata extends Schema.Class<Metadata, { readonly brand: unique symbol }>("Metadata")(
  {
    name: Schema.optional(Schema.String),
    description: Schema.optional(Schema.String),
  },
) {}

/**
 * Names a plugin's extra field and declares its schema on each supported part.
 * Use `Schema.optionalKey` when a part may omit the plugin's value.
 *
 * @stability stable
 * @category models
 */
export class ExtraExt<
  Pkg extends string,
  Id extends string,
  Response extends Schema.Constraint = never,
  Session extends Schema.Constraint = never,
> extends Data.Class<{
  packageName: Pkg;
  id: Id;
  metadata?: Metadata;
  response?: Response;
  session?: Session;
}> {
  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }
}

/**
 * An {@link ExtraExt} before its tag and target schemas are known.
 *
 * @stability stable
 * @category models
 */
export type Any = ExtraExt<string, string, Schema.Constraint, Schema.Constraint>;
