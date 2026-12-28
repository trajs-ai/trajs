import { VersionedSchema } from "@trajs/utils";
import { Record, Schema } from "effect";

export const _version = Schema.tag("ATIF-v2.0");

export const struct = <const Fields extends Schema.Struct.Fields>(fields: Fields) =>
  Schema.Struct({ _version, ...fields });

export const versioned = <const Fields extends Schema.Struct.Fields>(fields: Fields) =>
  struct(fields).pipe(VersionedSchema.make);

export const optionalFields = <const Fields extends Schema.Struct.Fields>(fields: Fields) =>
  Record.map(fields, (field) => Schema.optional(field));

export const nonNegative = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0));

export const positive = Schema.Natural.check(Schema.isGreaterThanOrEqualTo(1));
