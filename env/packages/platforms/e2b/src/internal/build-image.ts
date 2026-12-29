import { BuildError, type Containerfile } from "@trajs/env/build";
import type { BuildImage } from "@trajs/env/platform";
import { ByteSize, Effect, type Path, Redacted } from "effect";

export const resourceCapabilities = ["resources.cpuCount", "resources.memory"] as const;

const command = (args: ReadonlyArray<string>): string =>
  args.map((arg) => `'${arg.replaceAll("'", "'\\''")}'`).join(" ");

export const errorOf = (error: Error): BuildError =>
  error instanceof BuildError ? error : BuildError.failed(error.message);

export const checkSource = (path: Path.Path, src: string) => {
  const relative = path.normalize(src);

  return path.isAbsolute(src) || relative === ".." || relative.startsWith("../")
    ? Effect.fail(BuildError.failed(`E2B COPY source must be inside the build context: ${src}`))
    : Effect.void;
};

export const buildOptions = Effect.fnUntraced(function* (
  start: Containerfile.Containerfile["start"],
  { tag, resources, registry }: BuildImage.BuildOptions<(typeof resourceCapabilities)[number]>,
  strict = true,
) {
  const { cpuCount, memory } = resources ?? {};
  const memoryMB = memory === undefined ? undefined : ByteSize.toUnit(memory, "MiB");

  if (strict && cpuCount !== undefined && cpuCount !== 1 && (cpuCount % 2 !== 0 || cpuCount > 32)) {
    return yield* BuildError.failed("E2B requires 1 CPU or an even CPU count up to 32.");
  }

  if (strict && memoryMB !== undefined && (memoryMB < 128 || memoryMB % 2 !== 0)) {
    return yield* BuildError.failed("E2B requires an even number of MiB, at least 128.");
  }

  return {
    tags: tag === undefined ? undefined : [tag],
    cpuCount,
    memoryMB,
    registry:
      registry === undefined
        ? undefined
        : { username: registry.username, password: Redacted.make(registry.password) },
    startCmd: command(start.cmd),
    readyCmd: start.ready === undefined ? undefined : command(start.ready.cmd),
  };
});
