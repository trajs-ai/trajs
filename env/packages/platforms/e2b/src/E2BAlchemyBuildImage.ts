import { CreateTemplate } from "@alchemy.run/e2b/CreateTemplate";
import { Template as AlchemyTemplate, type TemplateFile } from "@alchemy.run/e2b/Template";
import { BuildContext, BuildError, Containerfile, Resources, Snapshot } from "@trajs/env/build";
import { BuildImage } from "@trajs/env/platform";
import type { RuntimeContext } from "alchemy/RuntimeContext";
import { Array, Effect, Path, Predicate, type Types } from "effect";

import { buildOptions, capabilities, checkSource, errorOf } from "#/internal/build-image.ts";

type Capability = (typeof capabilities)[number];

type BuildOptions = BuildImage.BuildOptions<Capability>;

interface Source {
  readonly src: Array.NonEmptyReadonlyArray<string>;
  readonly dest: string;
  readonly context: BuildContext.BuildContext;
}

type PrepareFiles<R> = (source: Source) => Effect.Effect<ReadonlyArray<TemplateFile>, Error, R>;

interface Options<R> {
  readonly files?: PrepareFiles<R> | undefined;
  readonly strict?: boolean | undefined;
}

const steps = <R>(
  { image, instructions }: Containerfile.Containerfile<Capability>,
  prepare: PrepareFiles<R> | undefined,
  context: BuildContext.BuildContext,
) =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const files: Array<TemplateFile> = [];
    const run: Array<string> = [];

    for (const instruction of instructions) {
      if (Predicate.isTagged(instruction, "Run")) {
        run.push(instruction.cmd);
        continue;
      }

      if (!Predicate.isTagged(instruction, "Copy")) {
        return yield* BuildError.failed(
          `Alchemy E2B file and run steps cannot express ${instruction._tag}.`,
        );
      }

      if (run.length > 0) {
        return yield* BuildError.failed("Alchemy E2B requires COPY before RUN.");
      }

      if (prepare === undefined) {
        return yield* BuildError.failed("Alchemy E2B COPY requires a files callback.");
      }

      const { src, dest } = instruction;

      for (const file of src) yield* checkSource(path, file);

      const entries = yield* prepare({ src, dest, context });

      for (const entry of entries) {
        if (!path.isAbsolute(entry.path)) {
          return yield* BuildError.failed("Alchemy E2B files require absolute destination paths.");
        }

        files.push(entry);
      }
    }

    return { image, files, run };
  }).pipe(Effect.provide(Path.layer));

export const template = <const Id extends string, R = never>(
  id: Id,
  source: Containerfile.Containerfile<Capability>,
  options: Options<R> & BuildOptions & { readonly name?: string | undefined } = {},
) =>
  AlchemyTemplate(
    id,
    Effect.gen(function* () {
      const missing = [
        ...Containerfile.requirements(source),
        ...(options.resources === undefined ? [] : Resources.requirements(options.resources)),
      ].filter((requirement) => !capabilities.some((capability) => capability === requirement));

      if (Array.isArrayNonEmpty(missing)) return yield* BuildError.unsupported(missing);

      const settings = yield* buildOptions(source.start, options, options.strict);

      const input = source.instructions.some(Predicate.isTagged("Copy"))
        ? yield* steps(source, options.files, options.context ?? BuildContext.empty)
        : { dockerfile: { content: Containerfile.toContainerfile(source) } };

      return { name: options.name, ...settings, ...input };
    }).pipe(Effect.orDie),
  );

export const platform = <R = never>(
  options: Options<R> & { readonly name: string },
): Effect.Effect<
  BuildImage.Platform<typeof capabilities>,
  never,
  CreateTemplate | RuntimeContext | Types.NoInfer<R>
> =>
  Effect.gen(function* () {
    const client = yield* CreateTemplate();
    const context = yield* Effect.context<RuntimeContext | R>();

    return BuildImage.Platform({
      capabilities,
      build: (source, settings) =>
        Effect.gen(function* () {
          const config = yield* buildOptions(source.start, settings, options.strict);
          const input = yield* steps(source, options.files, settings.context);

          const { templateId, buildId } = yield* client.build({
            name: options.name,
            ...config,
            ...input,
          });

          return Snapshot.make(`${templateId}:${buildId}`);
        }).pipe(Effect.provideContext(context), Effect.mapError(errorOf)),
    });
  });
