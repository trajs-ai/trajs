import { TerminalError } from "@trajs/env/TerminalEnv";
import { Match, Schema } from "effect";
import { RpcClientError } from "effect/rpc";

const NotFound = Schema.TaggedStruct("TerminalNotFound", {
  program: Schema.String,
});

const PermissionDenied = Schema.TaggedStruct("TerminalPermissionDenied", {
  program: Schema.String,
});

const Failed = Schema.TaggedStruct("TerminalFailed", {
  program: Schema.String,
  cause: Schema.Defect(),
});

export const terminalRpcError = Schema.Union([NotFound, PermissionDenied, Failed]);

export type TerminalRpcError = typeof terminalRpcError.Type;

export const toRpc = (error: TerminalError): TerminalRpcError =>
  Match.value(error.reason).pipe(
    Match.tag("TerminalNotFound", (reason) => NotFound.make({ program: reason.program })),
    Match.tag("TerminalPermissionDenied", (reason) =>
      PermissionDenied.make({ program: reason.program }),
    ),
    Match.tag("TerminalFailed", (reason) =>
      Failed.make({ program: reason.program, cause: reason.cause }),
    ),
    Match.exhaustive,
  );

export const fromRpc = (error: TerminalRpcError): TerminalError =>
  Match.value(error).pipe(
    Match.tag("TerminalNotFound", (reason) => TerminalError.notFound(reason.program)),
    Match.tag("TerminalPermissionDenied", (reason) =>
      TerminalError.permissionDenied(reason.program),
    ),
    Match.tag("TerminalFailed", (reason) => TerminalError.failed(reason.program, reason.cause)),
    Match.exhaustive,
  );

// A transport failure has no program of its own, so it joins the command that
// carried the request.
export const errorOf =
  (program: string) =>
  (error: TerminalRpcError | RpcClientError.RpcClientError): TerminalError =>
    Match.value(error).pipe(
      Match.tag("RpcClientError", (failure) => TerminalError.failed(program, failure)),
      Match.orElse(fromRpc),
    );
