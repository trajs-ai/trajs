import { createRequire } from "node:module";

import type { FileHandleEnv, FileSystemEnv, ProcessEnv, CommandEnv } from "@trajs/env";
import { Command } from "@trajs/envirt";
import { Effect, type Scope } from "effect";
import { expect } from "vite-plus/test";

import { NodeBash } from "#/index.ts";

const { resolve } = createRequire(import.meta.url);
const coreutils = resolve("@webpodjs/tool-coreutils/bin/coreutils.wasm");
const sed = resolve("@webpodjs/tool-busybox/bin/busybox.wasm");

export const commands = [
  Command.wasm("head", coreutils),
  Command.wasm("printenv", coreutils),
  Command.wasm("sed", sed),
  Command.wasm("tee", coreutils),
  Command.wasm("yes", coreutils),
];

type Services =
  | FileSystemEnv.FileSystemEnv
  | FileHandleEnv.FileHandleEnv
  | ProcessEnv.ProcessEnv
  | CommandEnv.CommandEnv;

export const inSandbox = <A, E>(
  program: Effect.Effect<A, E, Services | Scope.Scope>,
  layer = NodeBash.layer({ commands }),
) => program.pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise);

export const bytes = (value: string) => new TextEncoder().encode(value);

export const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

export const expectResult = (result: CommandEnv.Result, stdout: string, code = 0, stderr = "") => {
  expect(text(result.stderr)).toBe(stderr);
  expect(text(result.stdout)).toBe(stdout);
  expect(result.exit._tag).toBe("Exited");
  expect(result.exit).toMatchObject({ code });
};
