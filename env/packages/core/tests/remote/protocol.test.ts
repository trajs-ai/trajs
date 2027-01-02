import * as Remote from "@trajs/env/remote/RemoteChildProcessSpawner";
import { RemoteChildProcessSpawnerError as ProcessError } from "@trajs/env/remote/RemoteChildProcessSpawnerError";
import * as RemotePty from "@trajs/env/remote/RemotePty";
import * as RemoteSocket from "@trajs/env/remote/RemoteSocket";
import { Duration, Effect, Redacted, Schema } from "effect";
import { RpcSchema, RpcSerialization } from "effect/rpc";
import { expect, test } from "vite-plus/test";

import { pty, stdio } from "#/internal/stdio.ts";

const { codecFor } = RpcSerialization.RpcSerialization.pipe(
  Effect.provide(RpcSerialization.layerSchemaBinary()),
  Effect.runSync,
);

const spawn = Remote.childProcessSpawnerRpc.requests.get("spawn");
const write = stdio.requests.get("write");
const read = stdio.requests.get("read");
const resize = RemotePty.ptyRpc.requests.get("resize");

if (
  spawn?._tag !== "spawn" ||
  write?._tag !== "write" ||
  read?._tag !== "read" ||
  resize?._tag !== "resize"
) {
  throw new Error("Missing remote RPC");
}

const uuid = "b09c7594-5350-45c1-8202-555910f66b6d";
const ticket = Redacted.make(uuid);
const command = { command: "cat", args: [], options: {} };
const payload = { ticket, command, pipes: [] };

test("SchemaBinary preserves a pipeline, redacted words, unset variables and kill options", () => {
  const codec = codecFor(spawn.payloadSchema);

  const options = {
    env: { SECRET: Redacted.make("token"), UNSET: undefined, LANG: "C" },
    extendEnv: true,
    cwd: "src",
    shell: "/bin/sh",
    detached: true,
    windowsHide: true,
    killSignal: "SIGTERM",
    forceKillAfter: Duration.millis(125),
    stdin: { stream: "pipe", endOnDone: false, encoding: "utf8" },
    stdout: "overlapped",
    stderr: "ignore",
    additionalFds: { fd3: { type: "duplex" } },
  } as const;

  const value = {
    ticket,
    command: { ...command, args: ["a b", Redacted.make("private")], options },
    pipes: [{ from: "fd3", to: "stdin", command }, { command }],
    drain: ["stderr"],
  } as const;

  const bytes = Schema.encodeSync(codec)(value);
  const decoded = Schema.decodeUnknownSync(codec)(bytes);

  expect(bytes).toBeInstanceOf(Uint8Array);
  expect(Schema.toEquivalence(spawn.payloadSchema)(decoded, value)).toBe(true);
  expect(Redacted.value(decoded.ticket)).toBe(uuid);
  expect(decoded.command.options.env).toHaveProperty("UNSET", undefined);
  const secret = decoded.command.args[1];

  if (!Redacted.isRedacted(secret)) throw new Error("Lost redaction");

  expect(Redacted.value(secret)).toBe("private");
  expect(JSON.stringify(decoded)).not.toContain("private");
  expect(JSON.stringify(decoded)).not.toContain("token");
});

test("tickets and handles are UUID v4 credentials hidden in diagnostic output", () => {
  const handle = Schema.decodeSync(RemoteSocket.Id)({ id: uuid });

  expect(Redacted.value(handle.id)).toBe(uuid);
  expect(JSON.stringify({ handle, ticket })).not.toContain(uuid);

  for (const invalid of ["", "pid:42", uuid.replace("-45c1-", "-15c1-")]) {
    expect(() => Schema.decodeSync(RemoteSocket.Ticket)(invalid)).toThrow();
    expect(() => Schema.decodeSync(RemoteSocket.Id)({ id: invalid })).toThrow();
  }
});

test.each([
  { stdin: { stream: "inherit" } },
  { stdout: 1 },
  { stderr: "inherit" },
  { killSignal: "EXIT" },
  { forceKillAfter: Duration.infinity },
  { forceKillAfter: Duration.millis(-1) },
  { additionalFds: { fd2: { type: "output" } } },
  { additionalFds: { fd03: { type: "input" } } },
  { additionalFds: { fd65536: { type: "input" } } },
  { additionalFds: { fd4: 3 } },
  { additionalFds: { fd4: { type: "pipe" } } },
])("rejects invalid wire options %j", (options) => {
  expect(Schema.is(spawn.payloadSchema)({ ...payload, command: { ...command, options } })).toBe(
    false,
  );
});

test("every pipe has a destination and valid directional endpoints", () => {
  const valid = Schema.is(spawn.payloadSchema);

  expect(valid(payload)).toBe(true);
  expect(valid({ ...payload, command: { ...command, command: "" } })).toBe(false);
  expect(valid({ ...payload, pipes: [{ from: "all", to: "fd65535", command }] })).toBe(true);

  for (const pipe of [
    {},
    { from: "stdin", command },
    { to: "stdout", command },
    { to: "fd0", command },
  ]) {
    expect(valid({ ...payload, pipes: [pipe] })).toBe(false);
  }
});

test("stdio accepts binary chunks up to 1 MiB and unsigned 16-bit descriptors", () => {
  const encode = Schema.encodeSync(codecFor(write.payloadSchema));
  const data = new Uint8Array(1024 * 1024).fill(255);

  data[0] = 0;
  const bytes = encode({ fd: 65535, data });
  const result = Schema.decodeUnknownSync(codecFor(write.payloadSchema))(bytes);

  expect(result.fd).toBe(65535);
  expect(Buffer.compare(result.data, data)).toBe(0);

  for (const fd of [-1, 1.5, 65536]) {
    expect(() => encode({ fd, data })).toThrow();
    expect(Schema.is(read.payloadSchema)({ fd })).toBe(false);
  }

  const large = new Uint8Array(data.length + 1);

  expect(() => encode({ fd: 0, data: large })).toThrow();
  expect(Schema.is(read.successSchema.success)(large)).toBe(false);
});

test("terminal RPC has one combined byte stream and requires positive integral dimensions", () => {
  expect([...pty.requests.keys()].sort()).toEqual(["read", "write"]);
  const valid = Schema.is(resize.payloadSchema);

  expect(valid({ id: ticket, size: { columns: 80, rows: 24 } })).toBe(true);

  for (const n of [0, -1, 1.5]) {
    expect(valid({ id: ticket, size: { columns: n, rows: 24 } })).toBe(false);
    expect(valid({ id: ticket, size: { columns: 80, rows: n } })).toBe(false);
  }
});

test.each([
  ProcessError.badArgument("ChildProcess", "spawn", "inherit"),
  ProcessError.systemError("PermissionDenied", "ChildProcess", "spawn", {
    syscall: "execve",
    pathOrDescriptor: "/private/tool",
    description: "denied",
  }),
  ProcessError.signaled("SIGTERM"),
  ProcessError.invalidHandle("process.kill"),
  ProcessError.unavailable("spawn", "NotSent", "offline"),
  ProcessError.unavailable("spawn", "Unknown", "lost response"),
  ProcessError.protocolError("write", "Unknown", "bad response"),
])("SchemaBinary restores $reason._tag and its diagnostic fields", (error) => {
  const codec = codecFor(ProcessError);
  const decoded = Schema.decodeUnknownSync(codec)(Schema.encodeSync(codec)(error));

  expect(decoded).toBeInstanceOf(ProcessError);
  expect(decoded.reason).toBeInstanceOf(error.reason.constructor);
  expect(Schema.toEquivalence(ProcessError)(decoded, error)).toBe(true);
  expect(decoded.message).toBe(error.message);
});

test("all control and data RPC payloads, results and failures have binary layouts", () => {
  for (const group of [Remote.childProcessSpawnerRpc, RemotePty.ptyRpc, stdio, pty]) {
    for (const rpc of group.requests.values()) {
      const success = rpc.successSchema;

      expect(() => {
        codecFor(rpc.payloadSchema);
        codecFor(rpc.errorSchema);

        if (RpcSchema.isStreamSchema(success)) {
          codecFor(success.success);
          codecFor(success.error);
        } else {
          codecFor(success);
        }
      }, rpc._tag).not.toThrow();
    }
  }
});
