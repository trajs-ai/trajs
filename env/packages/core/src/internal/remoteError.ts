import { Schema } from "effect";

export const SystemErrorTag = Schema.Literals([
  "AlreadyExists",
  "BadResource",
  "Busy",
  "DirectoryNotEmpty",
  "InvalidData",
  "NotFound",
  "PermissionDenied",
  "TimedOut",
  "UnexpectedEof",
  "Unknown",
  "WouldBlock",
  "WriteZero",
]);

export type SystemErrorTag = typeof SystemErrorTag.Type;

// NotSent requires certainty that no part of the operation was sent.
export const Outcome = Schema.Literals(["NotSent", "Unknown"]);

export type Outcome = typeof Outcome.Type;

// Defect encodes undefined as null, so match undefined first.
export const Cause = Schema.Union([Schema.Undefined, Schema.Defect()]);
