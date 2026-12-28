import { CreateTemplate } from "@alchemy.run/e2b/CreateTemplate";
import { Template as AlchemyTemplate, type TemplateFile } from "@alchemy.run/e2b/Template";
import { BuildError, Resources, Snapshot, Template } from "@trajs/env/build";
import { BuildImage } from "@trajs/env/platform";
import type { RuntimeContext } from "alchemy/RuntimeContext";
import { Array, Effect, Layer, Path, Predicate } from "effect";

import { buildOptions, capabilities } from "#/internal/build-image.ts";

type Capability = (typeof capabilities)[number];

type BuildOptions = BuildImage.BuildOptions<Capability>;

interface Source extends Pick<BuildOptions, "context" | "ignore"> {
  readonly src: Array.NonEmptyReadonlyArray<string>;
  readonly dest: string;
}

interface Options<R> {
  readonly files?:
    | ((source: Source) => Effect.Effect<ReadonlyArray<TemplateFile>, Error, R>)
    | undefined;
  readonly strict?: boolean | undefined;
}

const steps = <R>(
  { image, instructions }: Template.Template<Capability>,
  prepare: Options<R>["files"],
  { context, ignore }: BuildOptions,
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

      for (const file of src) {
        const relative = path.normalize(file);

        if (path.isAbsolute(file) || relative === ".." || relative.startsWith("../")) {
          return yield* BuildError.failed(
            `E2B COPY source must be inside the build context: ${file}`,
          );
        }
      }

      const entries = yield* prepare({ src, dest, context, ignore });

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
  source: Template.Template<Capability>,
  options: Options<R> & BuildOptions & { readonly name?: string | undefined } = {},
) =>
  AlchemyTemplate(
    id,
    Effect.gen(function* () {
      const missing = [
        ...Template.requirements(source),
        ...(options.resources === undefined ? [] : Resources.requirements(options.resources)),
      ].filter((requirement) => !capabilities.some((capability) => capability === requirement));

      if (Array.isArrayNonEmpty(missing)) return yield* BuildError.unsupported(missing);

      const settings = yield* buildOptions(source.start, options, { strict: options.strict });

      const input = source.instructions.some(Predicate.isTagged("Copy"))
        ? yield* steps(source, options.files, options)
        : { dockerfile: { content: Template.toContainerfile(source) } };

      return { name: options.name, ...settings, ...input };
    }).pipe(Effect.orDie),
  );

interface LayerOptions<Name extends string, R> extends Options<R> {
  readonly name: string;
  readonly role?: BuildImage.Role<Name> | undefined;
}

export function layer<const Name extends string = typeof BuildImage.DefaultRole.name, R = never>(
  options: LayerOptions<Name, R>,
): Layer.Layer<BuildImage.Identifier<Name, Capability>, never, CreateTemplate | RuntimeContext | R>;
export function layer<R>(options: LayerOptions<string, R>) {
  return Effect.gen(function* () {
    const client = yield* CreateTemplate();
    const context = yield* Effect.context<RuntimeContext | R>();

    const platform = BuildImage.Platform({
      capabilities,
      build: (source, settings = {}) =>
        Effect.gen(function* () {
          const config = yield* buildOptions(source.start, settings, { strict: options.strict });
          const input = yield* steps(source, options.files, settings);

          const { templateId, buildId } = yield* client.build({
            name: options.name,
            ...config,
            ...input,
          });

          return Snapshot.make(`${templateId}:${buildId}`);
        }).pipe(
          Effect.provideContext(context),
          Effect.mapError((error) =>
            error instanceof BuildError ? error : BuildError.failed(error.message),
          ),
        ),
    });

    return BuildImage.layer(options.role ?? BuildImage.DefaultRole, platform);
  }).pipe(Layer.unwrap);
}
