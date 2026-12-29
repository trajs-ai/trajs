import { Array, Schema } from "effect";

import { Capability } from "#/build/Capability.ts";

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

export class BuildUnsupported extends Schema.TaggedError<
  BuildUnsupported,
  { readonly brand: unique symbol }
>()("BuildUnsupported", {
  missing: Schema.NonEmptyArray(Capability),
}) {
  override get message(): string {
    return `The backend cannot execute this containerfile: it lacks ${this.missing.join(", ")}.`;
  }
}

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
