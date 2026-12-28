import * as Templates from "@distilled.cloud/e2b/templates";
import { BuildError, Instruction, Snapshot, type Template } from "@trajs/env/build";
import { BuildImage } from "@trajs/env/platform";
import { Effect, Layer, Path, Predicate, Schedule, type Scope } from "effect";
import {
  Headers,
  type HttpBody,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
} from "effect/http";

import { buildOptions, capabilities } from "#/internal/build-image.ts";

const capabilitiesWithFiles = [...capabilities, "copy.chmod", "copy.chown"] as const;

type Capability = (typeof capabilitiesWithFiles)[number];

interface Source extends Pick<BuildImage.BuildOptions, "context" | "ignore"> {
  readonly src: string;
  readonly dest: string;
}

interface Files<R> {
  readonly filesHash: string;
  readonly archive: Effect.Effect<HttpBody.Stream | HttpBody.Uint8Array, Error, R | Scope.Scope>;
}

type PrepareFiles<R> = (source: Source) => Effect.Effect<Files<R>, Error, R | Scope.Scope>;

interface Options<Name extends string, R> {
  readonly name: string;
  readonly role?: BuildImage.Role<Name> | undefined;
  readonly files?: PrepareFiles<R> | undefined;
  readonly strict?: boolean | undefined;
}

const upload = <R>(templateID: string, source: Source, files: PrepareFiles<R>) =>
  Effect.gen(function* () {
    const { filesHash, archive } = yield* files(source);

    if (!/^[0-9a-f]{64}$/.test(filesHash)) {
      return yield* BuildError.failed("E2B COPY requires a lowercase SHA-256 files hash.");
    }

    const { present, url, headers } = yield* Templates.getTemplateFileUploadLink({
      templateID,
      hash: filesHash,
    });

    if (present) return filesHash;

    if (url === undefined) return yield* BuildError.failed("E2B returned no upload URL.");

    const body = yield* archive;

    if (body.contentLength === undefined) {
      return yield* BuildError.failed("E2B COPY requires a tar archive with a known length.");
    }

    const required = Headers.remove(Headers.fromInput(headers), "content-length");

    yield* HttpClientRequest.put(url, { body }).pipe(
      HttpClientRequest.setHeaders(required),
      HttpClient.execute,
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.mapError(({ response }) => {
        const status = response === undefined ? "" : ` (HTTP ${response.status})`;

        return BuildError.failed(`E2B failed to upload ${source.src}${status}.`);
      }),
    );

    return filesHash;
  }).pipe(Effect.scoped);

type CopyStep<R> = (
  templateID: string,
) => Effect.Effect<Templates.TemplateStep, Error, Templates.E2BOpContext | R>;

const stepOf = Instruction.matchOrElse(
  {
    Run: ({ cmd }) => Effect.succeed({ type: "RUN", args: [cmd] }),
    User: ({ user }) => Effect.succeed({ type: "USER", args: [user] }),
    Workdir: ({ path }) => Effect.succeed({ type: "WORKDIR", args: [path] }),
  },
  ({ _tag }) => Effect.fail(BuildError.failed(`Unsupported E2B instruction: ${_tag}`)),
);

const prepareSteps = <R>(
  instructions: ReadonlyArray<Instruction>,
  files: PrepareFiles<R> | undefined,
  { context, ignore }: BuildImage.BuildOptions<Capability>,
) =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const steps: Array<Templates.TemplateStep | CopyStep<R>> = [];

    for (const instruction of instructions) {
      if (!Predicate.isTagged(instruction, "Copy")) {
        steps.push(yield* stepOf(instruction));
        continue;
      }

      if (files === undefined) {
        return yield* BuildError.failed("E2B COPY requires a files callback.");
      }

      const { dest, chown, chmod } = instruction;

      if (chmod !== undefined && !/^[0-7]{3,4}$/.test(chmod)) {
        return yield* BuildError.failed("E2B COPY requires an octal mode such as 0755.");
      }

      const mode = chmod?.padStart(4, "0") ?? "";

      for (const src of instruction.src) {
        const relative = path.normalize(src);

        if (path.isAbsolute(src) || relative === ".." || relative.startsWith("../")) {
          return yield* BuildError.failed(
            `E2B COPY source must be inside the build context: ${src}`,
          );
        }

        const args = [src, dest, chown ?? "", mode];
        const source = { src, dest, context, ignore };

        steps.push((templateID) =>
          upload(templateID, source, files).pipe(
            Effect.map((filesHash) => ({ type: "COPY", args, filesHash })),
          ),
        );
      }
    }

    return steps;
  }).pipe(Effect.provide(Path.layer));

const waitForBuild = Effect.fnUntraced(function* (templateID: string, buildID: string) {
  const { status, reason } = yield* Templates.getTemplateBuildStatus({
    templateID,
    buildID,
    limit: 1,
  }).pipe(
    Effect.repeat({
      schedule: Schedule.spaced("1 second"),
      while: ({ status }) => status === "waiting" || status === "building",
    }),
  );

  if (status === "ready") return Snapshot.make(`${templateID}:${buildID}`);

  const message = reason?.message ?? `E2B build ${buildID} failed.`;

  return yield* BuildError.failed(
    reason?.step === undefined ? message : `${reason.step}: ${message}`,
  );
});

const build = <R>(
  { name, files, strict }: Options<string, R>,
  { instructions, image, start }: Template.Template<Capability>,
  options: BuildImage.BuildOptions<Capability> = {},
) =>
  Effect.gen(function* () {
    const prepared = yield* prepareSteps(instructions, files, options);

    const { registry, startCmd, readyCmd, ...resources } = yield* buildOptions(start, options, {
      strict,
    });

    const { templateID, buildID } = yield* Templates.createTemplate({ name, ...resources });

    const steps = yield* Effect.forEach(prepared, (step) =>
      Predicate.isFunction(step) ? step(templateID) : Effect.succeed(step),
    );

    yield* Templates.startTemplateBuild({
      templateID,
      buildID,
      fromImage: image,
      fromImageRegistry: registry === undefined ? undefined : { type: "registry", ...registry },
      steps,
      startCmd,
      readyCmd,
    });

    return yield* waitForBuild(templateID, buildID);
  }).pipe(
    Effect.mapError((error) =>
      error instanceof BuildError ? error : BuildError.failed(error.message),
    ),
  );

type ImageLayer<Name extends string, C extends Capability, R> = Layer.Layer<
  BuildImage.Identifier<Name, C>,
  never,
  Templates.E2BOpContext | R
>;

export function layer<const Name extends string = typeof BuildImage.DefaultRole.name, R = never>(
  options: Options<Name, R> & { readonly files: PrepareFiles<R> },
): ImageLayer<Name, Capability, R>;
export function layer<const Name extends string = typeof BuildImage.DefaultRole.name, R = never>(
  options: Options<Name, R>,
): ImageLayer<Name, (typeof capabilities)[number], R>;
export function layer<R>(options: Options<string, R>) {
  return Effect.context<Templates.E2BOpContext | R>().pipe(
    Effect.map((context) => {
      const platform = BuildImage.Platform({
        capabilities: options.files === undefined ? capabilities : capabilitiesWithFiles,
        build: (template, settings) =>
          build(options, template, settings).pipe(Effect.provideContext(context)),
      });

      return BuildImage.layer(options.role ?? BuildImage.DefaultRole, platform);
    }),
    Layer.unwrap,
  );
}
