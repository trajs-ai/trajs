import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FileSystemEnv, ObjectStorageEnv, ProcessEnv } from "@trajs/env";
import { Context, Effect, Exit, Stream } from "effect";
import { expect, test, vi } from "vite-plus/test";

import { Memenv } from "#/index.ts";

import { bytes } from "./sandbox.ts";

const isolatedTemp = async (run: (root: string) => Promise<void>) => {
  const root = mkdtempSync(join(tmpdir(), "memenv-test-"));

  try {
    vi.stubEnv("TMPDIR", root);
    vi.stubEnv("TEMP", root);
    vi.stubEnv("TMP", root);
    await run(root);
  } finally {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true });
  }
};

test.each(["success", "failure", "interruption"])(
  "the temporary database is removed on %s",
  (outcome) =>
    isolatedTemp(async (root) => {
      await Effect.gen(function* () {
        const memenv = yield* Memenv.Memenv;

        expect(readdirSync(root)).toEqual([]);

        let created = false;

        const exit = yield* Effect.gen(function* () {
          yield* memenv.create();

          const entries = readdirSync(root, { recursive: true, withFileTypes: true });

          created = entries.some((entry) => entry.isFile());

          if (outcome === "interruption") return yield* Effect.interrupt;

          if (outcome === "failure") return yield* Effect.fail("caller failure");
        }).pipe(Effect.scoped, Effect.exit);

        expect(created).toBe(true);

        if (outcome === "interruption") {
          expect(Exit.hasInterrupts(exit)).toBe(true);
        } else if (outcome === "failure") {
          expect(exit).toEqual(Exit.fail("caller failure"));
        } else {
          expect(Exit.isSuccess(exit)).toBe(true);
        }

        expect(readdirSync(root)).toEqual([]);
      }).pipe(Effect.provide(Memenv.layer()), Effect.runPromise);
    }),
);

test("an unusable temporary directory fails creation with SandboxError", () =>
  isolatedTemp(async (root) => {
    const path = join(root, "file");

    writeFileSync(path, "");
    vi.stubEnv("TMPDIR", path);
    vi.stubEnv("TEMP", path);
    vi.stubEnv("TMP", path);

    const result = await Effect.gen(function* () {
      const memenv = yield* Memenv.Memenv;

      return yield* memenv.create().pipe(Effect.result);
    }).pipe(Effect.scoped, Effect.provide(Memenv.layer()), Effect.runPromise);

    expect(result._tag).toBe("Failure");

    if (result._tag === "Failure") {
      expect(result.failure).toBeInstanceOf(Memenv.SandboxError);
      expect(result.failure.cause).toBeDefined();
    }

    expect(readdirSync(root)).toEqual(["file"]);
  }));

test("two live sandboxes have independent file and object data", async () => {
  await Effect.gen(function* () {
    const memenv = yield* Memenv.Memenv;
    const a = yield* memenv.create();
    const files = Context.get(a, FileSystemEnv.FileSystemEnv);
    const objects = Context.get(a, ObjectStorageEnv.ObjectStorageEnv);

    yield* files.write("/x", bytes("one"));
    yield* objects.write("x", bytes("one"));

    yield* Effect.gen(function* () {
      const b = yield* memenv.create();

      expect(yield* FileSystemEnv.exists("/x").pipe(Effect.provideContext(b))).toBe(false);
      expect(yield* ObjectStorageEnv.exists("x").pipe(Effect.provideContext(b))).toBe(false);

      yield* Context.get(b, FileSystemEnv.FileSystemEnv).write("/x", bytes("two"));
      yield* Context.get(b, ObjectStorageEnv.ObjectStorageEnv).write("x", bytes("two"));
    }).pipe(Effect.scoped);

    const body = yield* objects.get("x");

    expect(yield* body.stream().pipe(Stream.mkUint8Array)).toEqual(bytes("one"));
    expect(yield* FileSystemEnv.readFile("/x").pipe(Effect.provideContext(a))).toEqual(
      bytes("one"),
    );
  }).pipe(Effect.scoped, Effect.provide(Memenv.layer()), Effect.runPromise);
});

test("services and open byte views cannot be used after the sandbox scope ends", async () => {
  await Effect.gen(function* () {
    const memenv = yield* Memenv.Memenv;

    const { env, body } = yield* Effect.gen(function* () {
      const env = yield* memenv.create();
      const storage = Context.get(env, ObjectStorageEnv.ObjectStorageEnv);

      yield* storage.write("k", bytes("old"));

      return { env, body: yield* storage.get("k") };
    }).pipe(Effect.scoped);

    const fs = Context.get(env, FileSystemEnv.FileSystemEnv);
    const storage = Context.get(env, ObjectStorageEnv.ObjectStorageEnv);
    const process = Context.get(env, ProcessEnv.ProcessEnv);

    expect((yield* fs.stat("/").pipe(Effect.flip))._tag).toBe("FileSystemError");
    expect((yield* storage.get("k").pipe(Effect.flip))._tag).toBe("ObjectStorageError");
    expect((yield* body.readAlloc(1).pipe(Effect.flip))._tag).toBe("ObjectStorageError");
    expect((yield* process.spawn({ program: "pwd" }).pipe(Effect.flip))._tag).toBe("ProcessError");
  }).pipe(Effect.scoped, Effect.provide(Memenv.layer()), Effect.runPromise);
});

test("host files and environment variables are not inherited by the virtual workspace", () =>
  isolatedTemp(async (root) => {
    const path = join(root, "host-only");

    writeFileSync(path, "host");
    vi.stubEnv("MEMENV_HOST_ONLY", "host");

    await Effect.gen(function* () {
      const memenv = yield* Memenv.Memenv;
      const env = yield* memenv.create();

      expect(yield* FileSystemEnv.exists(path).pipe(Effect.provideContext(env))).toBe(false);

      const result = yield* Memenv.runShell('printf "%s" "$MEMENV_HOST_ONLY"').pipe(
        Effect.provideContext(env),
      );

      expect(result.exit).toMatchObject({ _tag: "Exited", code: 0 });
      expect(result.stdout).toHaveLength(0);
    }).pipe(Effect.scoped, Effect.provide(Memenv.layer()), Effect.runPromise);
  }));
