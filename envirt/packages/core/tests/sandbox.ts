import { FileHandleEnv, FileSystemEnv, type ProcessEnv, type CommandEnv } from "@trajs/env";
import { Effect, Layer, type Scope, Stdio } from "effect";
import { expect } from "vite-plus/test";

import { Bash, Command, type EnvirtError } from "#/index.ts";

export const bytes = (value: string) => new TextEncoder().encode(value);
export const text = (value: Uint8Array) => new TextDecoder().decode(value);

export const memory = FileHandleEnv.layerMemory.pipe(Layer.provideMerge(FileSystemEnv.layerMemory));

export const copy = Command.make("copy", {
  run: () => Stdio.Stdio.use((io) => Command.write(io.stdin)).pipe(Effect.as(0)),
});

type Files = FileSystemEnv.FileSystemEnv | FileHandleEnv.FileHandleEnv;

export const inSandbox = <A, E>(
  program: Effect.Effect<A, E, Files | ProcessEnv.ProcessEnv | CommandEnv.CommandEnv | Scope.Scope>,
  layer: Layer.Layer<
    ProcessEnv.ProcessEnv | CommandEnv.CommandEnv,
    EnvirtError,
    Files
  > = Bash.layer({
    commands: [copy],
  }),
): Promise<A> =>
  program.pipe(
    Effect.scoped,
    Effect.provide(layer.pipe(Layer.provideMerge(memory))),
    Effect.runPromise,
  );

export const expectResult = (result: CommandEnv.Result, stdout: string, code = 0, stderr = "") => {
  expect(result.exit._tag).toBe("Exited");
  expect(result.exit).toMatchObject({ code });
  expect(text(result.stderr)).toBe(stderr);
  expect(text(result.stdout)).toBe(stdout);
};
