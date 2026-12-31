import { readFile } from "node:fs/promises";

import { CommandEnv, ShellEnv } from "@trajs/env";
import { ProcessEnv } from "@trajs/env/ProcessEnv";
import { PtyEnv } from "@trajs/env/PtyEnv";
import { RemoteEnv } from "@trajs/env/remote";
import { Effect, Fiber, Result, Stream } from "effect";
import { expect, test } from "vite-plus/test";

import { closed, observe, startLog, useDaemon } from "./fixtures.ts";

const origin = useDaemon();
const cat = { program: "cat" };

test("stdin ends after the last byte, exit can precede reading both output streams", () =>
  Effect.gen(function* () {
    const host = yield* ProcessEnv;

    const child = yield* host.spawn({
      program: "sh",
      args: ["-c", "cat; printf done >&2; exit 7"],
    });

    yield* Stream.make(Uint8Array.of(0, 255), Uint8Array.of(10, 128)).pipe(
      Stream.rechunk(1),
      Stream.run(child.stdin),
    );
    expect(yield* child.exit).toMatchObject({ code: 7 });
    expect(yield* child.stderr.pipe(Stream.mkUint8Array)).toEqual(new TextEncoder().encode("done"));
    expect(yield* child.stdout.pipe(Stream.mkUint8Array)).toEqual(Uint8Array.of(0, 255, 10, 128));
  }).pipe(Effect.scoped, Effect.provide(RemoteEnv.layer(origin())), Effect.runPromise));

test("a terminal reports its resized dimensions and remains readable after input finishes", () =>
  Effect.gen(function* () {
    const host = yield* PtyEnv;

    const terminal = yield* host.open({
      program: "sh",
      args: ["-c", "read line; stty size; printf 'received:%s' \"$line\""],
      size: { columns: 80, rows: 24 },
    });

    yield* terminal.resize({ columns: 132, rows: 43 });
    yield* Stream.make("hello\r").pipe(Stream.encodeText, Stream.run(terminal.input));
    const bytes = yield* terminal.output.pipe(Stream.mkUint8Array);
    const output = new TextDecoder().decode(bytes);
    expect(output).toContain("43 132");
    expect(output).toContain("received:hello");
    expect(yield* terminal.exit).toMatchObject({ code: 0 });
  }).pipe(Effect.scoped, Effect.provide(RemoteEnv.layer(origin())), Effect.runPromise));

test("session scopes release their own data sockets while all four services share the same control socket", () =>
  Effect.gen(function* () {
    const { url, connections } = yield* observe(origin());
    const paths = () => connections.map(({ path }) => path);

    yield* Effect.gen(function* () {
      yield* CommandEnv.run({ program: "true" });
      const processes = yield* ProcessEnv;
      const terminals = yield* PtyEnv;
      const child = yield* processes.spawn(cat);
      yield* Effect.gen(function* () {
        yield* terminals.open(cat);
        expect(paths()).toEqual(["/", "/socket", "/socket"]);
      }).pipe(Effect.scoped);

      yield* closed(connections[2].socket);
      expect(connections[1].socket.destroyed).toBe(false);
      yield* Stream.empty.pipe(Stream.run(child.stdin));
      expect(yield* child.exit).toMatchObject({ code: 0 });
      expect((yield* ShellEnv.run({ script: "printf alive" })).stdout).toBe("alive");
    }).pipe(Effect.scoped, Effect.provide(RemoteEnv.layer(url)));

    expect(paths()).toEqual(["/", "/socket", "/socket"]);
    yield* closed(connections[1].socket);
    yield* closed(connections[0].socket);
  }).pipe(Effect.scoped, Effect.runPromise));

test("a broken process data socket leaves the sibling process and control connection usable", () =>
  Effect.gen(function* () {
    const { url, connections } = yield* observe(origin());
    yield* Effect.gen(function* () {
      const host = yield* ProcessEnv;
      const first = yield* host.spawn(cat);
      const second = yield* host.spawn(cat);
      const data = connections.filter(({ path }) => path === "/socket");
      expect(data).toHaveLength(2);
      data[0].socket.destroy();
      yield* first.stdout.pipe(Stream.runDrain, Effect.exit);
      yield* Stream.make("still running").pipe(Stream.encodeText, Stream.run(second.stdin));
      expect(yield* second.stdout.pipe(Stream.mkUint8Array)).toEqual(
        new TextEncoder().encode("still running"),
      );
      expect(yield* second.exit).toMatchObject({ code: 0 });
      yield* first.exit.pipe(Effect.flip);
      expect(connections.filter(({ path }) => path === "/")).toHaveLength(1);
    }).pipe(Effect.scoped, Effect.provide(RemoteEnv.layer(url)));
  }).pipe(Effect.scoped, Effect.runPromise));

test("losing control closes process and PTY data sockets and invalidates both handles", () =>
  Effect.gen(function* () {
    const { url, connections } = yield* observe(origin());
    yield* Effect.gen(function* () {
      const processes = yield* ProcessEnv;
      const terminals = yield* PtyEnv;
      const child = yield* processes.spawn(cat);
      const terminal = yield* terminals.open(cat);
      const control = connections.find(({ path }) => path === "/");
      const data = connections.filter(({ path }) => path === "/socket");

      if (!control) throw new Error("Missing control connection");
      expect(data).toHaveLength(2);

      control.socket.destroy();
      yield* Effect.forEach(data, ({ socket }) => closed(socket));
      yield* child.exit.pipe(Effect.flip);
      yield* terminal.resize({ columns: 80, rows: 24 }).pipe(Effect.flip);
    }).pipe(Effect.scoped, Effect.provide(RemoteEnv.layer(url)));
  }).pipe(Effect.scoped, Effect.runPromise));

test("losing a spawn response never starts the command again after reconnect", () =>
  Effect.gen(function* () {
    const { url, connections } = yield* observe(origin());
    const file = yield* startLog;

    yield* Effect.gen(function* () {
      const host = yield* ProcessEnv;
      yield* CommandEnv.run({ program: "true" });
      const control = connections.find(({ path }) => path === "/");

      if (!control) throw new Error("Missing control connection");

      control.host.pause();

      const pending = yield* host
        .spawn({
          program: "sh",
          args: ["-c", 'printf x >> "$1"; exec cat', "--", file],
        })
        .pipe(Effect.result, Effect.forkScoped);

      yield* Effect.promise(async () => {
        await expect.poll(() => readFile(file, "utf8")).toBe("x");
      });
      control.socket.destroy();
      expect(yield* Fiber.join(pending)).toSatisfy(Result.isFailure);
      yield* Effect.promise(async () => {
        await expect.poll(() => connections.filter(({ path }) => path === "/").length).toBe(2);
      });
      yield* CommandEnv.run({ program: "true" });
      expect(yield* Effect.promise(() => readFile(file, "utf8"))).toBe("x");
      expect(connections.filter(({ path }) => path === "/socket")).toHaveLength(1);
    }).pipe(Effect.scoped, Effect.provide(RemoteEnv.layer(url)));
  }).pipe(Effect.scoped, Effect.runPromise));
