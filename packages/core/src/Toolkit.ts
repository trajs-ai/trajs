import { Schema } from "effect";
import type * as Toolkit from "effect/ai/Toolkit";

import * as Tool from "#/Tool.ts";

export * from "effect/ai/Toolkit";

export const ToolkitRepresentation = Schema.Record(Schema.String, Tool.ToolRepresentation); // for SchemaRepresentation

export type ToolkitRepresentation = Schema.Schema.Type<typeof ToolkitRepresentation>;

export const ToolkitRepresentationPatch = Schema.Record(
  Schema.String,
  Schema.NullOr(Tool.ToolRepresentation),
);

export type ToolkitRepresentationPatch = Schema.Schema.Type<typeof ToolkitRepresentationPatch>;

/**
 * Converts a toolkit into its {@link ToolkitRepresentation}.
 *
 * **Details**
 *
 * The record is keyed by tool name. Handlers are not part of the
 * representation, so restoring it yields tools only.
 *
 * @see {@link fromRepresentation} for the inverse
 * @stability stable
 * @category converting
 */
export const toRepresentation = ({ tools }: Toolkit.Any): ToolkitRepresentation =>
  Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => [name, Tool.toRepresentation(tool)]),
  );

/**
 * Restores the tools of a toolkit from a {@link ToolkitRepresentation}.
 *
 * **When to use**
 *
 * Use with `Toolkit.make` to rebuild a toolkit from a stored representation.
 *
 * **Details**
 *
 * Returns the tools keyed by tool name. Every tool goes through
 * {@link Tool.fromRepresentation}, so handlers, annotations, `toModelOutput`,
 * and approval policy must be supplied again when the toolkit is rebuilt, and
 * `revivers` are forwarded for schemas that need them.
 *
 * **Example** (Restoring a toolkit)
 *
 * ```ts
 * import { Schema } from "effect";
 * import { Tool, Toolkit } from "@trajs/core";
 *
 * const weather = Tool.make("get_weather", {
 *   parameters: Schema.Struct({ location: Schema.String })
 * });
 *
 * const stored = Toolkit.toRepresentation(Toolkit.make(weather));
 * const tools = Toolkit.fromRepresentation(stored);
 *
 * Object.keys(tools) // => ["get_weather"]
 * ```
 *
 * @see {@link toRepresentation} for the inverse
 * @stability stable
 * @category constructors
 */
export const fromRepresentation = (
  representation: ToolkitRepresentation,
  options?: Tool.FromRepresentationOptions,
): Record<string, Tool.Any> =>
  Object.fromEntries(
    Object.entries(representation).map(([name, tool]) => [
      name,
      Tool.fromRepresentation(tool, options),
    ]),
  );
