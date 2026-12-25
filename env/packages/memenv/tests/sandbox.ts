import type { ProcessEnv } from "@trajs/env";
import { Effect, type Layer, type Scope } from "effect";
import { expect } from "vite-plus/test";

import { Memenv } from "#/index.ts";

export const bytes = (value: string) => new TextEncoder().encode(value);
export const text = (value: Uint8Array) => new TextDecoder().decode(value);

export const inSandbox = <A, E>(
  program: Effect.Effect<A, E, Memenv.Env | Scope.Scope>,
  layer: Layer.Layer<Memenv.Memenv, Memenv.ConfigurationError> = Memenv.layer(),
): Promise<A> =>
  Effect.gen(function* () {
    const memenv = yield* Memenv.Memenv;
    const env = yield* memenv.create();

    return yield* program.pipe(Effect.provideContext(env), Effect.scoped);
  }).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise);

export const expectResult = (result: ProcessEnv.Result, stdout: string, code = 0, stderr = "") => {
  expect(result.exit._tag).toBe("Exited");
  expect(result.exit).toMatchObject({ code });
  expect(text(result.stderr)).toBe(stderr);
  expect(text(result.stdout)).toBe(stdout);
};
