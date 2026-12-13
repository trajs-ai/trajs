import type { TerminalEnv } from "@trajs/env";
import { Snapshot } from "@trajs/env-build";
import { Array, Duration, Formatter, Predicate, Schema } from "effect";

import { RuntimeCapability } from "#/RuntimeCapability.ts";

const Reason = Schema.TaggedUnion({
  StartUnsupported: { missing: Schema.NonEmptyArray(RuntimeCapability) },
  StartTimeout: { duration: Schema.Duration },
  StartExited: {
    exit: Schema.TaggedUnion({
      Exited: { code: Schema.Int },
      Signaled: { signal: Schema.String },
    }),
  },
  StartFailed: { cause: Schema.Defect() },
});

export class StartError extends Schema.TaggedError<StartError, { readonly brand: unique symbol }>()(
  "StartError",
  {
    artifact: Snapshot.fields.artifact,
    reason: Reason,
  },
) {
  static readonly unsupported = (
    artifact: Snapshot["artifact"],
    missing: Array.NonEmptyReadonlyArray<RuntimeCapability>,
  ) => new StartError({ artifact, reason: Reason.cases.StartUnsupported.make({ missing }) });

  static readonly timedOut = (artifact: Snapshot["artifact"], duration: Duration.Duration) =>
    new StartError({ artifact, reason: Reason.cases.StartTimeout.make({ duration }) });

  static readonly exited = (artifact: Snapshot["artifact"], exit: TerminalEnv.Exit) =>
    new StartError({ artifact, reason: Reason.cases.StartExited.make({ exit }) });

  static readonly failed = (artifact: Snapshot["artifact"], cause: unknown) =>
    new StartError({ artifact, reason: Reason.cases.StartFailed.make({ cause }) });

  override get message(): string {
    const reference = this.artifact.reference;

    return Reason.match(this.reason, {
      StartUnsupported: ({ missing }) =>
        `Cannot start '${reference}' without ${missing.join(", ")}.`,
      StartTimeout: ({ duration }) =>
        `Starting '${reference}' timed out after ${Duration.format(duration)}.`,
      StartExited: ({ exit }) =>
        `'${reference}' exited before it was ready (${Predicate.isTagged(exit, "Exited") ? exit.code : exit.signal}).`,
      StartFailed: ({ cause }) => `Failed to start '${reference}': ${Formatter.format(cause)}`,
    });
  }
}

export class InstanceError extends Schema.TaggedError<
  InstanceError,
  { readonly brand: unique symbol }
>()("InstanceError", {
  id: Schema.String,
  operation: Schema.Literals(["wait", "stop"]),
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Instance '${this.id}' failed on ${this.operation}: ${Formatter.format(this.cause)}`;
  }
}
