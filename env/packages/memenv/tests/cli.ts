import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { FileSystemEnv, ProcessEnv } from "@trajs/env";
import * as NodeFileSystemEnv from "@trajs/env-platform-node/NodeFileSystemEnv";
import * as NodeProcessEnv from "@trajs/env-platform-node/NodeProcessEnv";
import { Context, Effect, Layer } from "effect";
import { beforeAll, describe } from "vite-plus/test";

import { Memenv } from "#/index.ts";
import { standard } from "#/internal/commands/standard.ts";

export const Root = Context.Reference<string>("test/Root", { defaultValue: () => "/" });

const ubuntu2610 = () => {
  if (process.platform !== "linux" || !existsSync("/etc/os-release")) return false;

  const release = readFileSync("/etc/os-release", "utf8");

  return /^ID="?ubuntu"?$/m.test(release) && /^VERSION_ID="?26\.10"?$/m.test(release);
};

const executable = (name: string, version: RegExp) => {
  const paths = (process.env.PATH ?? "").split(":");

  if (process.platform === "darwin" && name !== "coreutils") {
    const formula = name === "find" ? "findutils" : name;
    const bin = name === "bash" ? "bin" : "libexec/gnubin";

    paths.unshift(
      ...["/opt/homebrew", "/usr/local"].map((base) => join(base, "opt", formula, bin)),
    );
  }

  for (const path of paths) {
    const file = resolve(path, name);

    if (!existsSync(file)) continue;

    const { status, stdout } = spawnSync(file, ["--version"], {
      encoding: "utf8",
      env: { ...process.env, LC_ALL: "C" },
    });

    if (status === 0 && version.test(stdout)) return file;
  }

  if (name === "coreutils")
    throw new Error("Install the uutils coreutils multicall binary on PATH for memenv CLI tests");

  throw new Error("memenv CLI tests require " + name + " matching " + version);
};

const install = (bin: string) => {
  const coreutils = executable("coreutils", /multi-call binary/);
  const commands = new Set(execFileSync(coreutils, ["--list"], { encoding: "utf8" }).split("\n"));

  if (!execFileSync(coreutils, ["cat", "--version"], { encoding: "utf8" }).includes("uutils"))
    throw new Error("Install uutils coreutils on PATH");

  for (const { name } of standard) {
    if (name === "find" || name === "grep") continue;

    if (!commands.has(name)) throw new Error("coreutils is missing " + name);

    symlinkSync(coreutils, join(bin, name));
  }

  const bash = executable("bash", /GNU bash, version [5-9]/);

  symlinkSync(bash, join(bin, "bash"));
  symlinkSync(bash, join(bin, "sh"));
  symlinkSync(executable("grep", /GNU grep/), join(bin, "grep"));
  symlinkSync(executable("find", /GNU findutils/), join(bin, "find"));
};

const temporary = () => {
  const prefix = join(tmpdir(), "memenv-");

  return realpathSync(mkdtempSync(prefix));
};

const remove = (path: string) => rmSync(path, { recursive: true, force: true });

const local = (path: string) =>
  Layer.effectContext(
    Effect.gen(function* () {
      const fs = yield* FileSystemEnv.FileSystemEnv;
      const host = yield* ProcessEnv.ProcessEnv;

      const root = yield* Effect.acquireRelease(Effect.sync(temporary), (dir) =>
        Effect.sync(() => remove(dir)),
      );

      const file = (name: string) => join(root, resolve("/", name));

      return Context.make(Root, root).pipe(
        Context.add(FileSystemEnv.FileSystemEnv, {
          stat: (name) => fs.stat(file(name)),
          readDirectory: (name) => fs.readDirectory(file(name)),
          makeDirectory: (name, options) => fs.makeDirectory(file(name), options),
          remove: (name, options) => fs.remove(file(name), options),
          rename: (from, to) => fs.rename(file(from), file(to)),
          read: (name) => fs.read(file(name)),
          write: (name, data) => fs.write(file(name), data),
        }),
        Context.add(ProcessEnv.ProcessEnv, {
          spawn: ({ program, args = [], directory = "/", environment }) =>
            host.spawn({
              program: "/usr/bin/env",
              args: [
                "-i",
                "PATH=" + path,
                "LC_ALL=C.UTF-8",
                ...Object.entries(environment ?? {}).map(([k, v]) => k + "=" + v),
                program,
                ...args,
              ],
              directory: file(directory),
            }),
        }),
      );
    }),
  ).pipe(Layer.provide(Layer.merge(NodeFileSystemEnv.layerFileSystem, NodeProcessEnv.layer)));

const virtual = Layer.effectContext(Memenv.Memenv.use((env) => env.create())).pipe(
  Layer.provide(Memenv.layer()),
);

type Run = <A, E>(
  program: Effect.Effect<A, E, FileSystemEnv.FileSystemEnv | ProcessEnv.ProcessEnv>,
) => Promise<A>;

export const cli = (suite: (run: Run) => void) => {
  const describeCli = describe.skipIf(process.env.MEMENV_CLI !== "1");

  describeCli("coreutils", () => {
    let path = "/usr/bin:/bin";

    beforeAll(() => {
      if (ubuntu2610()) return;

      path = temporary();

      try {
        install(path);
      } catch (error) {
        remove(path);
        throw error;
      }

      return () => remove(path);
    });

    suite((program) => program.pipe(Effect.provide(local(path)), Effect.runPromise));
  });

  describeCli("memenv", () => {
    suite((program) => program.pipe(Effect.provide(virtual), Effect.runPromise));
  });
};
