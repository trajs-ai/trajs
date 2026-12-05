/**
 * Tool declarations in storable form, and the inverse that rebuilds them.
 *
 * Re-exports the `effect/ai/Tool` module. {@link ToolRepresentation} describes a tool
 * as plain JSON, and {@link fromRepresentation} turns it back into a live tool.
 *
 * @stability stable
 */

import { Schema, SchemaRepresentation } from "effect";
import * as Tool from "effect/ai/Tool";

export * from "effect/ai/Tool";

/**
 * Schema for a tool declaration as plain JSON.
 *
 * **Details**
 *
 * The `parameters`, `success`, and `failure` fields hold
 * `SchemaRepresentation` documents, not live schemas, so a decoded
 * representation is not callable on its own.
 *
 * @see {@link fromRepresentation} for the inverse that rebuilds a tool
 * @stability stable
 * @category schemas
 */
export const ToolRepresentation = Schema.Struct({
  name: Schema.String,
  description: Schema.optional(Schema.String),
  failureMode: Schema.Literals(["error", "return"]),
  execution: Schema.optional(Schema.Literals(["server", "client"])),
  parameters: Schema.Json,
  success: Schema.Json,
  failure: Schema.Json,
});

/**
 * The decoded form of {@link ToolRepresentation}.
 *
 * @stability stable
 * @category models
 */
export type ToolRepresentation = Schema.Schema.Type<typeof ToolRepresentation>;

/**
 * Options for {@link fromRepresentation}.
 *
 * @stability stable
 * @category configuration
 */
export interface FromRepresentationOptions {
  /**
   * Revivers used to rebuild declarations and checks.
   *
   * @default []
   */
  readonly revivers?: ReadonlyArray<SchemaRepresentation.AnyReviver> | undefined;
}

const toJson = (schema: Schema.Top): Schema.Json =>
  SchemaRepresentation.toJson(SchemaRepresentation.toRepresentation(schema.ast));

const fromJson = (
  json: Schema.Json,
  revivers: ReadonlyArray<SchemaRepresentation.AnyReviver>,
): Schema.Top =>
  SchemaRepresentation.fromRepresentation(SchemaRepresentation.fromJson(json), { revivers });

/**
 * Converts a tool into its {@link ToolRepresentation}.
 *
 * **Details**
 *
 * Only fields that are always JSON data are kept. Handlers, annotations,
 * `toModelOutput`, and `needsApproval` are code or policy, so they are omitted.
 *
 * @see {@link fromRepresentation} for the inverse
 * @stability stable
 * @category converting
 */
export const toRepresentation = ({
  name,
  description,
  failureMode,
  execution,
  successSchema,
  failureSchema,
  parametersSchema,
}: Tool.Any): ToolRepresentation => ({
  name,
  description,
  failureMode,
  execution,
  parameters: toJson(parametersSchema),
  success: toJson(successSchema),
  failure: toJson(failureSchema),
});

/**
 * Rebuilds a user-defined tool from a {@link ToolRepresentation}.
 *
 * **When to use**
 *
 * Use to obtain live tool values from a stored toolkit representation.
 *
 * **Details**
 *
 * The tool keeps the name, description, schemas, failure mode, and execution
 * mode of the tool it was converted from. Its `id` is derived from the name,
 * the same way {@link Tool.make} derives it for user-defined tools.
 *
 * Pass `revivers` for schemas built from declarations or checks, such as
 * `Schema.Date` or `Schema.isMinLength`, since no reviver is installed by
 * default.
 *
 * **Gotchas**
 *
 * The result carries no handler, annotations, `toModelOutput`, or approval
 * policy, which the caller supplies again when building the toolkit. A schema
 * that no reviver covers, or a malformed document, throws.
 *
 * **Example** (Restoring a tool)
 *
 * ```ts
 * import { Schema } from "effect";
 * import { Tool } from "@trajs/core";
 *
 * const weather = Tool.make("get_weather", {
 *   description: "Get weather information",
 *   parameters: Schema.Struct({ location: Schema.String })
 * });
 *
 * const restored = Tool.fromRepresentation(Tool.toRepresentation(weather));
 *
 * restored.name // => "get_weather"
 * restored.description // => "Get weather information"
 * ```
 *
 * @see {@link toRepresentation} for the inverse
 * @stability stable
 * @category constructors
 */
export const fromRepresentation = (
  representation: ToolRepresentation,
  { revivers = [] }: FromRepresentationOptions = {},
): Tool.Any =>
  Tool.make(representation.name, {
    description: representation.description,
    failureMode: representation.failureMode,
    execution: representation.execution,
    parameters: fromJson(representation.parameters, revivers),
    success: fromJson(representation.success, revivers),
    failure: fromJson(representation.failure, revivers),
  });
