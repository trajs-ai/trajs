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

export const toRepresentation = ({ tools }: Toolkit.Any): ToolkitRepresentation =>
  Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => [name, Tool.toRepresentation(tool)]),
  );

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
