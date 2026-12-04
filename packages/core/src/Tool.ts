import { Schema, SchemaRepresentation } from "effect";
import * as Tool from "effect/ai/Tool";

export * from "effect/ai/Tool";

export const ToolRepresentation = Schema.Struct({
  parameters: Schema.Json,
  success: Schema.Json,
  failure: Schema.Json,
});

export type ToolRepresentation = Schema.Schema.Type<typeof ToolRepresentation>;

const toJson = (schema: Schema.Top): Schema.Json =>
  SchemaRepresentation.toJson(SchemaRepresentation.toRepresentation(schema.ast));

export const toRepresentation = ({
  successSchema,
  failureSchema,
  parametersSchema,
}: Tool.Any): ToolRepresentation => ({
  parameters: toJson(parametersSchema),
  success: toJson(successSchema),
  failure: toJson(failureSchema),
});
