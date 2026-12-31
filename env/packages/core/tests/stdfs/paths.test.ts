import { basename, join } from "node:path";

import { ByteSize, Effect, FileSystem, Option, PathFilter, PlatformError } from "effect";
import { expect, test, vi } from "vite-plus/test";

import { client, sandbox } from "./fixtures.ts";

test("the host resolves relative paths and enforces access, ownership and copy options", () =>
  Effect.gen(function* () {
    const access = vi.fn(() => Effect.void);
    const chmod = vi.fn(() => Effect.void);
    const chown = vi.fn(() => Effect.void);
    const copy = vi.fn(() => Effect.void);
    const copyFile = vi.fn(() => Effect.void);
    const fs = yield* client(FileSystem.makeNoop({ access, chmod, chown, copy, copyFile }));
    const path = "mount/../private";

    yield* fs.access(path, { readable: true, writable: false });
    yield* fs.chmod(path, 0o640);
    yield* fs.chown(path, 0, 42);
    yield* fs.copy(path, "./backup", { overwrite: false, preserveTimestamps: true });
    yield* fs.copyFile(path, "./snapshot");

    expect(access).toHaveBeenCalledExactlyOnceWith(path, { readable: true, writable: false });
    expect(chmod).toHaveBeenCalledExactlyOnceWith(path, 0o640);
    expect(chown).toHaveBeenCalledExactlyOnceWith(path, 0, 42);
    expect(copy).toHaveBeenCalledExactlyOnceWith(path, "./backup", {
      overwrite: false,
      preserveTimestamps: true,
    });
    expect(copyFile).toHaveBeenCalledExactlyOnceWith(path, "./snapshot");
  }).pipe(Effect.scoped, Effect.runPromise));

test("the host follows a symlink before resolving the next parent component", () =>
  Effect.gen(function* () {
    const { host, root } = yield* sandbox;
    const mount = join(root, "mount");
    yield* host.makeDirectory(join(root, "target", "sub"), { recursive: true });
    yield* host.symlink(join(root, "target", "sub"), mount);
    yield* host.writeFileString(join(root, "private"), "lexical");
    yield* host.writeFileString(join(root, "target", "private"), "resolved");

    const fs = yield* client(host);
    expect(yield* fs.readFileString(mount + "/../private")).toBe("resolved");
  }).pipe(Effect.scoped, Effect.runPromise));

test("exclusive open cannot truncate a file created just before the host open", () =>
  Effect.gen(function* () {
    const { host, root } = yield* sandbox;
    const path = join(root, "data");
    const access = vi.fn(host.access);
    const exists = vi.fn(host.exists);

    const open = vi.fn<FileSystem.FileSystem["open"]>((name, options) =>
      host.writeFileString(name, "winner").pipe(Effect.andThen(host.open(name, options))),
    );

    const fs = yield* client({ ...host, access, exists, open });
    const error = yield* fs.open(path, { flag: "wx" }).pipe(Effect.flip);
    expect(error).toMatchObject({ reason: { _tag: "AlreadyExists" } });
    expect(open).toHaveBeenCalledExactlyOnceWith(path, { flag: "wx" });
    expect(access).not.toHaveBeenCalled();
    expect(exists).not.toHaveBeenCalled();
    expect(yield* host.readFileString(path)).toBe("winner");
  }).pipe(Effect.scoped, Effect.runPromise));

test("stat and readFile observe external changes without a watch notification", () =>
  Effect.gen(function* () {
    const { host, root } = yield* sandbox;
    const path = join(root, "data");
    const fs = yield* client(host);
    yield* host.writeFile(path, Uint8Array.of(1));
    expect((yield* fs.stat(path)).size).toBe(1n);

    yield* host.writeFile(path, Uint8Array.of(2, 3));
    expect((yield* fs.stat(path)).size).toBe(2n);
    expect([...(yield* fs.readFile(path))]).toEqual([2, 3]);

    yield* host.writeFile(path, Uint8Array.of(4, 5));
    expect([...(yield* fs.readFile(path))]).toEqual([4, 5]);

    yield* host.remove(path);
    expect(yield* fs.stat(path).pipe(Effect.flip)).toMatchObject({ reason: { _tag: "NotFound" } });
    expect(yield* fs.readFile(path).pipe(Effect.flip)).toMatchObject({
      reason: { _tag: "NotFound" },
    });
  }).pipe(Effect.scoped, Effect.runPromise));

test("recursive copies are independent, and recursive removal only affects the target tree", () =>
  Effect.gen(function* () {
    const { host, root } = yield* sandbox;
    const fs = yield* client(host);
    const src = join(root, "src");
    const dst = join(root, "dst");
    const path = join(src, "sub", "data");

    yield* fs.makeDirectory(join(src, "sub"), { recursive: true });
    yield* host.writeFileString(path, "original");
    yield* fs.copy(src, dst);
    yield* fs.rename(join(dst, "sub", "data"), join(dst, "renamed"));
    yield* fs.truncate(join(dst, "renamed"), 3);

    expect(yield* host.readFileString(join(dst, "renamed"))).toBe("ori");
    expect((yield* fs.readDirectory(src, { recursive: true })).sort()).toEqual([
      "sub",
      join("sub", "data"),
    ]);
    expect(yield* fs.readDirectoryEntries(src)).toEqual([{ name: "sub", type: "Directory" }]);

    yield* fs.remove(dst, { recursive: true });
    yield* fs.remove(dst, { force: true });
    expect(yield* host.exists(dst)).toBe(false);
    expect(yield* host.readFileString(path)).toBe("original");
  }).pipe(Effect.scoped, Effect.runPromise));

test("links share the target, copies do not, and lstat observes the link itself", () =>
  Effect.gen(function* () {
    const { host, root } = yield* sandbox;
    const fs = yield* client(host);
    const path = join(root, "data");
    const link = join(root, "soft");
    const hard = join(root, "hard");
    const copy = join(root, "copy");

    yield* host.writeFileString(path, "abc");
    yield* fs.symlink("data", link);
    yield* fs.link(path, hard);
    yield* fs.copyFile(path, copy);
    yield* fs.truncate(hard);

    expect(yield* fs.readLink(link)).toBe("data");
    expect(yield* fs.realPath(link)).toBe(yield* host.realPath(path));
    expect((yield* fs.lstat(link)).type).toBe("SymbolicLink");
    expect(yield* fs.stat(link)).toMatchObject({ type: "File", size: 0n });
    expect(yield* host.readFileString(copy)).toBe("abc");
  }).pipe(Effect.scoped, Effect.runPromise));

test("stat retains full-width identifiers, byte sizes, optional dates and absent fields", () =>
  Effect.gen(function* () {
    const { host, root } = yield* sandbox;
    const date = new Date("2020-05-01T03:02:01.123Z");

    const info: FileSystem.File.Info = {
      ...(yield* host.stat(root)),
      dev: 2n ** 63n + 1n,
      ino: Option.some(2n ** 60n + 3n),
      size: ByteSize.bytes(2n ** 54n + 5n),
      mtime: Option.some(date),
      birthtime: Option.none(),
      uid: Option.some(0),
    };

    const utimes = vi.fn(() => Effect.void);
    const fs = yield* client(FileSystem.makeNoop({ stat: () => Effect.succeed(info), utimes }));

    yield* fs.utimes("data", 0, date);
    expect(utimes).toHaveBeenCalledExactlyOnceWith("data", 0, date);
    const result = yield* fs.stat("data");
    expect(result).toEqual(info);
    expect(Option.getOrThrow(result.mtime)).toBeInstanceOf(Date);
    expect(Option.isNone(result.birthtime)).toBe(true);
  }).pipe(Effect.scoped, Effect.runPromise));

test("exists catches only NotFound and preserves a host access denial", () =>
  Effect.gen(function* () {
    const denied = {
      _tag: "PermissionDenied",
      module: "FileSystem",
      method: "access",
      pathOrDescriptor: "private",
      syscall: "access",
      description: "search denied",
    } as const;

    const host = FileSystem.makeNoop({});

    const fs = yield* client({
      ...host,
      access: (path) => {
        if (path === "private") return Effect.fail(PlatformError.systemError(denied));

        if (path === "public") return Effect.void;

        return host.access(path);
      },
    });

    expect(yield* fs.exists("missing")).toBe(false);
    expect(yield* fs.exists("public")).toBe(true);
    const error = yield* fs.exists("private").pipe(Effect.flip);
    expect(error).toBeInstanceOf(PlatformError.PlatformError);
    expect(error).toMatchObject({ reason: denied });
  }).pipe(Effect.scoped, Effect.runPromise));

test("glob runs a closure locally and resolves unknown directory entries on the host", () =>
  Effect.gen(function* () {
    const { host, root } = yield* sandbox;
    yield* host.makeDirectory(join(root, "src"));
    yield* host.writeFileString(join(root, "src", "keep.ts"), "");
    yield* host.writeFileString(join(root, "src", "skip.ts"), "");
    yield* host.symlink("src", join(root, "alias"));

    const fs = yield* client({
      ...host,
      glob: () => Effect.die("glob must not run on the host"),
      readDirectoryEntries: (path) =>
        host
          .readDirectoryEntries(path)
          .pipe(
            Effect.map((entries) =>
              entries.map(({ name }) => ({ name, type: "Unknown" as const })),
            ),
          ),
    });

    const selected = new Set(["keep.ts"]);

    const match = vi.fn(
      (path: string, directory: boolean) => !directory && selected.has(basename(path)),
    );

    expect(yield* fs.glob(PathFilter.select([PathFilter.include({ match })]), { root })).toEqual([
      "src/keep.ts",
    ]);
    expect(match).toHaveBeenCalledWith("src/skip.ts", false);
  }).pipe(Effect.scoped, Effect.runPromise));
