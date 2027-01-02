import { RemoteChildProcessSpawner } from "@trajs/env/remote/RemoteChildProcessSpawner";
import { Deferred, Effect, Fiber, PlatformError, Redacted, Sink, Stream } from "effect";
import { ChildProcess } from "effect/process";
import { expect, test } from "vite-plus/test";

import { input, run, text } from "./fixtures.ts";

test("spawn preserves literal argv, binary stderr, the remote pid and nonzero exit", () =>
  Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;

    const child = yield* remote.spawn(
      ChildProcess.make(
        "sh",
        [
          "-c",
          'printf "%s|%s|%s|%s" "$$" "$1" "$2" "$SECRET"; printf "\\000\\377" >&2; exit 17',
          "--",
          "$HOME x",
          Redacted.make("a b"),
        ],
        { env: { SECRET: Redacted.make("ok") } },
      ),
    );

    const [out, err, status] = yield* Effect.all(
      [text(child.stdout), child.stderr.pipe(Stream.mkUint8Array), child.exitStatus],
      { concurrency: "unbounded" },
    );

    expect(out).toBe(`${child.pid}|$HOME x|a b|ok`);
    expect(err).toEqual(Uint8Array.of(0, 255));
    expect(status).toEqual({ _tag: "Exited", code: 17 });
    expect(yield* child.exitCode).toBe(17);
    expect(yield* child.isRunning).toBe(false);
  }).pipe(run));

test("a multi-stage pipeline exposes only its input and final output", () =>
  Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;

    const command = ChildProcess.make("cat").pipe(
      ChildProcess.pipeTo(ChildProcess.make("tr", ["a-z", "A-Z"])),
      ChildProcess.pipeTo(ChildProcess.make("sort")),
    );

    const child = yield* remote.spawn(command);

    const [out, err, status] = yield* Effect.all(
      [
        text(child.stdout),
        text(child.stderr),
        child.exitStatus,
        input("two\none\n").pipe(Stream.run(child.stdin)),
      ],
      { concurrency: "unbounded" },
    );

    expect(out).toBe("ONE\nTWO\n");
    expect(err).toBe("");
    expect(status).toEqual({ _tag: "Exited", code: 0 });
  }).pipe(run));

test("a pipeline can select stderr and feed an additional input without starting its local source", () =>
  Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;
    let started = false;

    const source = Stream.fromEffect(
      Effect.sync(() => {
        started = true;

        return Uint8Array.of(0);
      }),
    );

    const target = ChildProcess.make("sh", ["-c", "cat <&3"], {
      additionalFds: { fd3: { type: "input", stream: source } },
    });

    const command = ChildProcess.make("sh", ["-c", "printf discarded; printf selected >&2"]).pipe(
      ChildProcess.pipeTo(target, { from: "stderr", to: "fd3" }),
    );

    expect(yield* remote.string(command)).toBe("selected");
    expect(started).toBe(false);
  }).pipe(run));

test("local stdin and output sinks run on the client and expose transformed bytes", () =>
  Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;

    const upper = Sink.fold(
      () => "",
      () => true,
      (s, bytes: Uint8Array) => Effect.succeed(s + new TextDecoder().decode(bytes)),
    ).pipe(
      Sink.ignoreLeftover,
      Sink.map((s) => new TextEncoder().encode(s.toUpperCase())),
    );

    const child = yield* remote.spawn(
      ChildProcess.make("sh", ["-c", "cat; printf warn >&2"], {
        stdin: input("hello"),
        stdout: upper,
        stderr: { stream: upper },
      }),
    );

    expect(yield* text(child.stdout)).toBe("HELLO");
    expect(yield* text(child.stderr)).toBe("WARN");
  }).pipe(run));

test("all merges both descriptors without assuming cross-stream ordering", () =>
  Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;
    const child = yield* remote.spawn(ChildProcess.make("sh", ["-c", "printf A; printf B >&2"]));

    expect((yield* text(child.all)).split("").sort()).toEqual(["A", "B"]);
  }).pipe(run));

test("text helpers handle UTF-8, CRLF, a final partial line and opt-in stderr", () =>
  Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;

    const command = ChildProcess.make("sh", [
      "-c",
      "printf '世界\\r\\n\\nlast'; printf 'warn' >&2",
    ]);

    expect(yield* remote.lines(command)).toEqual(["世界", "", "last"]);
    expect(yield* remote.streamLines(command).pipe(Stream.runCollect)).toEqual([
      "世界",
      "",
      "last",
    ]);
    expect(yield* remote.streamString(command).pipe(Stream.mkString)).toBe("世界\r\n\nlast");
    expect(
      yield* remote.string(ChildProcess.make("sh", ["-c", "printf warn >&2"]), {
        includeStderr: true,
      }),
    ).toBe("warn");
    expect(yield* remote.exitCode(ChildProcess.make("sh", ["-c", "exit 23"]))).toBe(23);
  }).pipe(run));

test("missing executables preserve the platform failure category", () =>
  Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;

    const error = yield* remote
      .spawn(ChildProcess.make("/no-such-trajs-executable"))
      .pipe(Effect.flip);

    expect(error.reason).toMatchObject({ _tag: "RemoteChildProcessSystemError", tag: "NotFound" });
  }).pipe(run));

test("a child can stop reading stdin early and still report its own exit status", () =>
  Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;
    const stopped = yield* Deferred.make<void>();

    const stdin = input("first\n").pipe(
      Stream.forever,
      Stream.ensuring(Deferred.succeed(stopped, undefined)),
    );

    const command = ChildProcess.make(
      "sh",
      ["-c", 'read line; exec 0<&-; read suffix <&3 && printf "%s:%s" "$line" "$suffix"'],
      { stdin, additionalFds: { fd3: { type: "input" } } },
    );

    const child = yield* remote.spawn(command);
    const status = yield* child.exitStatus.pipe(Effect.forkScoped);

    yield* Effect.promise(() => expect.poll(() => Deferred.isDoneUnsafe(stopped)).toBe(true));
    yield* input("done\n").pipe(Stream.run(child.getInputFd(3)));
    expect(yield* text(child.stdout)).toBe("first:done");
    expect(yield* Fiber.join(status)).toEqual({ _tag: "Exited", code: 0 });
  }).pipe(run));

test("a failed client input cannot masquerade as successful EOF", () =>
  Effect.gen(function* () {
    const remote = yield* RemoteChildProcessSpawner;

    const failure = PlatformError.systemError({
      _tag: "PermissionDenied",
      module: "source",
      method: "read",
    });

    const command = ChildProcess.make("cat", { stdin: Stream.fail(failure) });
    const error = yield* remote.exitCode(command).pipe(Effect.flip);

    expect(error.reason).toMatchObject({
      _tag: "RemoteChildProcessSystemError",
      tag: "PermissionDenied",
      method: "read",
    });
  }).pipe(run));
