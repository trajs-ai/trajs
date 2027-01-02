import { Effect, Schema, Stream } from "effect";
import { RpcClientDefect, RpcClientError } from "effect/rpc/RpcClientError";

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

// Effect RPC decodes individual chunks and exits with orDie.
const invalidResponse = (cause: Schema.SchemaError) =>
  new RpcClientError({
    reason: new RpcClientDefect({ message: "Invalid RPC response", cause }),
  });

export const mapRpcError =
  <E>(map: (error: E | RpcClientError) => E) =>
  <A, R>(self: Effect.Effect<A, E | RpcClientError, R>) =>
    self.pipe(
      Effect.catchDefect((cause) =>
        Schema.isSchemaError(cause) ? Effect.fail(invalidResponse(cause)) : Effect.die(cause),
      ),
      Effect.mapError(map),
    );

export const mapRpcStreamError =
  <E>(map: (error: E | RpcClientError) => E) =>
  <A, R>(self: Stream.Stream<A, E | RpcClientError, R>) =>
    self.pipe(
      Stream.catchDefect((cause) =>
        Schema.isSchemaError(cause) ? Stream.fail(invalidResponse(cause)) : Stream.die(cause),
      ),
      Stream.mapError(map),
    );
