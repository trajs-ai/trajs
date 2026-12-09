import { Schema, SchemaRepresentation } from "effect";
import * as Tool from "effect/ai/Tool";

export * from "effect/ai/Tool";

// These fields have no JSON data type, and `SchemaBinary` encodes each declaration natively.
export const Uint8Array = Schema.Uint8Array;

export const Date = Schema.Date;

export const DateTimeUtc = Schema.DateTimeUtc;

export const DateTimeZoned = Schema.DateTimeZoned;

export const Duration = Schema.Duration;

export const BigDecimal = Schema.BigDecimal;

// effect installs no reviver implicitly, so these cover the fields above plus the common containers.
export const defaultRevivers: ReadonlyArray<SchemaRepresentation.AnyReviver> = [
  SchemaRepresentation.Uint8ArrayReviver,
  SchemaRepresentation.DateReviver,
  SchemaRepresentation.DateTimeUtcReviver,
  SchemaRepresentation.DateTimeZonedReviver,
  SchemaRepresentation.DurationReviver,
  SchemaRepresentation.BigDecimalReviver,
  SchemaRepresentation.OptionReviver,
  SchemaRepresentation.ResultReviver,
];

export const ToolRepresentation = Schema.Struct({
  name: Schema.String,
  description: Schema.optional(Schema.String),
  failureMode: Schema.Literals(["error", "return"]),
  execution: Schema.optional(Schema.Literals(["server", "client"])),
  parameters: Schema.Json,
  success: Schema.Json,
  failure: Schema.Json,
});

export type ToolRepresentation = Schema.Schema.Type<typeof ToolRepresentation>;

export interface FromRepresentationOptions {
  readonly revivers?: ReadonlyArray<SchemaRepresentation.AnyReviver> | undefined;
}

const toJson = (schema: Schema.Top): Schema.Json =>
  SchemaRepresentation.toJson(SchemaRepresentation.toRepresentation(schema.ast));

const fromJson = (
  json: Schema.Json,
  revivers: ReadonlyArray<SchemaRepresentation.AnyReviver>,
): Schema.Top =>
  SchemaRepresentation.fromRepresentation(SchemaRepresentation.fromJson(json), {
    revivers: [...defaultRevivers, ...revivers],
  });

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
