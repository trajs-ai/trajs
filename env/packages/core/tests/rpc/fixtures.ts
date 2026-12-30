import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createConnection, createServer, type Socket } from "node:net";
import { devNull, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

import { Effect, Predicate } from "effect";
import { beforeAll } from "vite-plus/test";

export const startDaemon = async () => {
  const child = spawn(
    "vpx",
    ["./src/bin.ts", "--config", devNull, "--host", "127.0.0.1", "--port", "0"],
    {
      cwd: new URL("../../../../apps/rpcd/", import.meta.url),
      detached: true,
      stdio: ["ignore", "pipe", "inherit"],
    },
  );

  const exited = once(child, "exit");

  const stop = async () => {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      process.kill(-child.pid, "SIGTERM");
    }

    await exited;
  };

  for await (const line of createInterface({ input: child.stdout })) {
    const address = /Listening on http:\/\/127\.0\.0\.1:(\d+)/.exec(line);

    if (address) {
      child.stdout.resume();

      return { url: "ws://127.0.0.1:" + address[1], stop };
    }
  }

  await stop();
  throw new Error("rpcd stopped before announcing its listening address");
};

export const useDaemon = () => {
  let url: string;
  beforeAll(async () => {
    const daemon = await startDaemon();
    url = daemon.url;

    return daemon.stop;
  });

  return () => url;
};

const forward = async (url: string) => {
  const connections: Array<{ path: string; socket: Socket; host: Socket }> = [];
  const sockets = new Set<Socket>();

  const server = createServer((client) => {
    const host = createConnection(Number(new URL(url).port), "127.0.0.1");
    sockets.add(client);
    sockets.add(host);

    const close = () => {
      client.destroy();
      host.destroy();
      sockets.delete(client);
      sockets.delete(host);
    };

    for (const socket of [client, host]) {
      socket.on("error", close);
      socket.once("close", close);
    }

    let line = "";

    const read = (bytes: Buffer) => {
      line += bytes.toString("latin1");

      if (!line.includes("\r\n")) return;
      client.off("data", read);
      connections.push({ path: line.split(" ")[1], socket: client, host });
    };

    client.on("data", read);
    client.pipe(host);
    host.pipe(client);
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();

  if (!address || Predicate.isString(address)) throw new Error("Expected a TCP listener");

  return {
    url: "ws://127.0.0.1:" + address.port,
    connections,
    close: async () => {
      const closed = once(server, "close");
      server.close();

      for (const socket of sockets) socket.destroy();
      await closed;
    },
  };
};

export const observe = (url: string) =>
  Effect.acquireRelease(
    Effect.promise(() => forward(url)),
    (proxy) => Effect.promise(proxy.close),
  );

const prefix = join(tmpdir(), "rpc-session-");

export const startLog = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(prefix)),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
).pipe(Effect.map((dir) => join(dir, "starts")));

export const closed = (socket: Socket) =>
  Effect.promise(async () => {
    if (!socket.destroyed) await once(socket, "close");
  });
