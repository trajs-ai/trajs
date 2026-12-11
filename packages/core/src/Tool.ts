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

// effect installs no reviver implicitly, so a tool reads back every schema it
// states: each value with no JSON data type, and each check a schema carries.
// @effect-diagnostics unstableApiUsage:off
export const defaultRevivers: ReadonlyArray<SchemaRepresentation.AnyReviver> = [
  SchemaRepresentation.isTrimmedReviver,
  SchemaRepresentation.isPatternReviver,
  SchemaRepresentation.isStringFiniteReviver,
  SchemaRepresentation.isStringBigIntReviver,
  SchemaRepresentation.isStringSymbolReviver,
  SchemaRepresentation.isUUIDReviver,
  SchemaRepresentation.isGUIDReviver,
  SchemaRepresentation.isULIDReviver,
  SchemaRepresentation.isAsciiReviver,
  SchemaRepresentation.isStartingWithReviver,
  SchemaRepresentation.isEndingWithReviver,
  SchemaRepresentation.isIncludingReviver,
  SchemaRepresentation.isUppercasedReviver,
  SchemaRepresentation.isLowercasedReviver,
  SchemaRepresentation.isCapitalizedReviver,
  SchemaRepresentation.isUncapitalizedReviver,
  SchemaRepresentation.isFiniteReviver,
  SchemaRepresentation.isGreaterThanReviver,
  SchemaRepresentation.isGreaterThanOrEqualToReviver,
  SchemaRepresentation.isLessThanReviver,
  SchemaRepresentation.isLessThanOrEqualToReviver,
  SchemaRepresentation.isBetweenReviver,
  SchemaRepresentation.isMultipleOfReviver,
  SchemaRepresentation.isIntReviver,
  SchemaRepresentation.isMinLengthReviver,
  SchemaRepresentation.isMaxLengthReviver,
  SchemaRepresentation.isBetweenLengthReviver,
  SchemaRepresentation.isMinCodePointsReviver,
  SchemaRepresentation.isMaxCodePointsReviver,
  SchemaRepresentation.isBetweenCodePointsReviver,
  SchemaRepresentation.isMinSizeReviver,
  SchemaRepresentation.isMaxSizeReviver,
  SchemaRepresentation.isBetweenSizeReviver,
  SchemaRepresentation.isMinPropertiesReviver,
  SchemaRepresentation.isMaxPropertiesReviver,
  SchemaRepresentation.isBetweenPropertiesReviver,
  SchemaRepresentation.isPropertyNamesReviver,
  SchemaRepresentation.isUniqueReviver,
  SchemaRepresentation.isUniqueKeyReviver,
  SchemaRepresentation.OptionReviver,
  SchemaRepresentation.ResultReviver,
  SchemaRepresentation.RedactedReviver,
  SchemaRepresentation.CauseReasonReviver,
  SchemaRepresentation.CauseReviver,
  SchemaRepresentation.ErrorInstanceReviver,
  SchemaRepresentation.ExitReviver,
  SchemaRepresentation.ReadonlyMapReviver,
  SchemaRepresentation.GraphReviver,
  SchemaRepresentation.HashMapReviver,
  SchemaRepresentation.ReadonlySetReviver,
  SchemaRepresentation.HashSetReviver,
  SchemaRepresentation.ChunkReviver,
  SchemaRepresentation.RegExpReviver,
  SchemaRepresentation.URLReviver,
  SchemaRepresentation.DateReviver,
  SchemaRepresentation.DurationReviver,
  SchemaRepresentation.ByteSizeReviver,
  SchemaRepresentation.BigDecimalReviver,
  SchemaRepresentation.SemVerReviver,
  SchemaRepresentation.SemVerRangeReviver,
  SchemaRepresentation.RationalReviver,
  SchemaRepresentation.FileReviver,
  SchemaRepresentation.FormDataReviver,
  SchemaRepresentation.URLSearchParamsReviver,
  SchemaRepresentation.DateTimeUtcReviver,
  SchemaRepresentation.TimeZoneOffsetReviver,
  SchemaRepresentation.TimeZoneNamedReviver,
  SchemaRepresentation.TimeZoneReviver,
  SchemaRepresentation.DateTimeZonedReviver,
  SchemaRepresentation.isGreaterThanDateReviver,
  SchemaRepresentation.isGreaterThanOrEqualToDateReviver,
  SchemaRepresentation.isLessThanDateReviver,
  SchemaRepresentation.isLessThanOrEqualToDateReviver,
  SchemaRepresentation.isBetweenDateReviver,
  SchemaRepresentation.isGreaterThanBigIntReviver,
  SchemaRepresentation.isGreaterThanOrEqualToBigIntReviver,
  SchemaRepresentation.isLessThanBigIntReviver,
  SchemaRepresentation.isLessThanOrEqualToBigIntReviver,
  SchemaRepresentation.isBetweenBigIntReviver,
  SchemaRepresentation.JsonReviver,
  SchemaRepresentation.MutableJsonReviver,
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
