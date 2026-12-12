import { Array, Schema } from "effect";

import { Capability } from "#/Capability.ts";

// The provider ran and the build did not produce a snapshot, so the output it
// left behind is the whole explanation a caller gets.
export class BuildFailed extends Schema.TaggedError<
  BuildFailed,
  { readonly brand: unique symbol }
>()("BuildFailed", {
  output: Schema.String,
}) {
  override get message(): string {
    return `Build failed:\n${this.output}`;
  }
}

// The provider never ran: the template names parameters it is not built to
// execute, and `missing` is what the caller drops or the backend learns.
export class BuildUnsupported extends Schema.TaggedError<
  BuildUnsupported,
  { readonly brand: unique symbol }
>()("BuildUnsupported", {
  missing: Schema.NonEmptyArray(Capability),
}) {
  override get message(): string {
    return `The backend cannot execute this template: it lacks ${this.missing.join(", ")}.`;
  }
}

// A caller catches one tag for every build failure and reads `reason`, while the
// statics keep the nesting out of the call site.
const Reason = Schema.Union([BuildFailed, BuildUnsupported]);

export class BuildError extends Schema.TaggedError<BuildError, { readonly brand: unique symbol }>()(
  "BuildError",
  {
    reason: Reason,
  },
) {
  static readonly failed = (output: string) =>
    new BuildError({ reason: new BuildFailed({ output }) });

  static readonly unsupported = (missing: Array.NonEmptyReadonlyArray<Capability>) =>
    new BuildError({ reason: new BuildUnsupported({ missing }) });

  override get message(): string {
    return this.reason.message;
  }
}
