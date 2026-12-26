import { ToolExtension, ToolExtensionKit } from "@trajs/core";
import { FileSystemEnv } from "@trajs/env";
import * as ToolPlugin from "@trajs/harness/ToolPlugin";
import { VersionedSchema } from "@trajs/utils";
import { Effect, Result, Schema } from "effect";

import { applyHunks, summarize, verifyHunks } from "#/internal/apply.ts";
import { parsePatch } from "#/internal/patch.ts";

const packageName = "@trajs/harness-apply-patch";

const ApplyPatchParameters = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  patch: Schema.String,
}).pipe(VersionedSchema.make);

const ApplyPatchSuccess = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  message: Schema.String,
}).pipe(VersionedSchema.make);

const ApplyPatchFailure = Schema.Struct({
  _version: Schema.tag("1.0.0"),
  message: Schema.String,
}).pipe(VersionedSchema.make);

const ApplyPatch = ToolExtension.make({
  packageName,
  id: "apply_patch",
  description:
    "The `apply_patch` tool can be used to edit files. This is a FREEFORM tool, so do not wrap the patch in JSON.",
  parameters: ApplyPatchParameters,
  success: ApplyPatchSuccess,
  failure: ApplyPatchFailure,
  failureMode: "return",
});

export const applyPatchKit = ToolExtensionKit.make(ApplyPatch);

export const plugin = ToolPlugin.make(packageName, "apply-patch", applyPatchKit, {
  dependencies: [FileSystemEnv.FileSystemEnv],
});

const failureOf = (message: string) => ({
  _version: "1.0.0" as const,
  message,
});

const buildHandlers = (toolkit: typeof plugin.toolkit) =>
  Effect.succeed(
    toolkit.of({
      "@trajs/harness-apply-patch/apply-patch/apply_patch": Effect.fn(function* ({ patch }) {
        const args = parsePatch(patch);

        if (Result.isFailure(args))
          return yield* Effect.fail(
            failureOf(`apply_patch verification failed: ${args.failure.message}`),
          );

        yield* verifyHunks(args.success.hunks).pipe(
          Effect.mapError((error) =>
            failureOf(`apply_patch verification failed: ${error.message}`),
          ),
        );

        const affected = yield* applyHunks(args.success.hunks).pipe(
          Effect.mapError((error) => failureOf(error.message)),
        );

        return { _version: "1.0.0" as const, message: summarize(affected) };
      }),
    }),
  );

export const handlers = plugin.toLayer(buildHandlers);
