import { Schema } from "effect";

import * as Containerfile from "#/build/Containerfile.ts";
import * as Resources from "#/build/Resources.ts";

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
  missing: Schema.NonEmptyArray(Schema.Union([Containerfile.Capability, Resources.Capability])),
}) {
  override get message(): string {
    return `The backend cannot build this image: it lacks ${this.missing.join(", ")}.`;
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

  static readonly unsupported = (missing: BuildUnsupported["missing"]) =>
    new BuildError({ reason: new BuildUnsupported({ missing }) });

  override get message(): string {
    return this.reason.message;
  }
}
