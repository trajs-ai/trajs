import { allRights, direntSize, Errno, maxBytes } from "#/internal/wasi/preview1.ts";

// These fragments form a standalone script shared by worker threads, Bun and Worker Loader.
const memory = String.raw`
const limit = ${maxBytes};
const encoder = new TextEncoder();
const empty = new Uint8Array();
const isError = (value) => typeof value === "number" && value < 0;
const suspend = (f) => new WebAssembly.Suspending(f);

function memoryOf(bufferOf) {
  let current;

  // The guest may replace its buffer with memory.grow between calls.
  function view() {
    const buffer = bufferOf();
    if (current?.buffer !== buffer) current = new DataView(buffer);
    return current;
  }

  const bytes = (p, size) => new Uint8Array(bufferOf(), p >>> 0, size >>> 0);

  return {
    bytes,
    copy: (p, data) => bytes(p, data.length).set(data),
    u32: (p) => view().getUint32(p, true),
    put: (p, value) => view().setUint32(p >>> 0, value, true),
    put64: (p, value) => view().setBigUint64(p >>> 0, BigInt(value), true),
  };
}

function strings(values, { put, copy }) {
  const items = values.map((value) => encoder.encode(value + "\0"));
  const size = items.reduce((total, item) => total + item.length, 0);

  return {
    sizes(count, length) {
      put(count, items.length);
      put(length, size);
      return 0;
    },
    get(p, data) {
      for (const item of items) {
        put(p, data);
        copy(data, item);
        data += item.length;
        p += 4;
      }
      return 0;
    },
  };
}
`;

const io = String.raw`
function ioOf(call, { bytes, u32, put }) {
  function vectors(p, count) {
    const parts = [];
    let size = 0;

    for (let i = 0; i < count && size < limit; i++, p += 8) {
      const length = Math.min(u32(p + 4), limit - size);
      if (!length) continue;

      parts.push(bytes(u32(p), length));
      size += length;
    }
    return { parts, size };
  }

  async function read(fd, p, count, out) {
    const { parts, size } = vectors(p >>> 0, count);
    const data = size ? await call(["read", fd, size]) : empty;
    if (isError(data)) return -data;

    let offset = 0;
    for (const part of parts) {
      if (offset >= data.length) break;
      part.set(data.subarray(offset, offset + part.length));
      offset += part.length;
    }

    put(out, data.length);
    return 0;
  }

  async function write(fd, p, count, out) {
    const { parts, size } = vectors(p >>> 0, count);
    const data = new Uint8Array(size);
    let offset = 0;

    for (const part of parts) {
      data.set(part, offset);
      offset += part.length;
    }

    const written = size ? await call(["write", fd, data]) : 0;
    if (isError(written)) return -written;

    put(out, written);
    return 0;
  }

  return { fd_read: suspend(read), fd_write: suspend(write) };
}
`;

const files = String.raw`
function filesOf(call, { bytes, copy, put, put64 }) {
  const header = ${direntSize};
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const path = (p, n) => decoder.decode(bytes(p, n));
  const at = (op) => suspend(async (fd, p, n) => -(await call([op, fd, path(p, n)])));
  const rights = (value) => Number(value & ${allRights}n);
  const root = encoder.encode("/");
  let preopened = true;

  async function result(request, p, store = copy) {
    const value = await call(request);
    if (isError(value)) return -value;

    store(p, value);
    return 0;
  }

  async function readdir(fd, p, size, cookie, out) {
    const target = bytes(p, size);
    let used = 0;

    for (;;) {
      const remaining = target.length - used;
      const data = await call(["readdir", fd, Number(cookie), Math.min(remaining, limit)]);
      if (isError(data)) return -data;

      target.set(data, used);
      if (data.length < limit || data.length === remaining) {
        used += data.length;
        break;
      }

      // Resume at the last complete dirent and overwrite any partial entry.
      const view = new DataView(data.buffer, data.byteOffset, data.length);
      let last = 0;
      let offset = 0;
      while (offset + header <= data.length) {
        const end = offset + header + view.getUint32(offset + 16, true);
        if (end > data.length) break;
        last = offset;
        offset = end;
      }
      if (!offset) return ${Errno.nameTooLong};
      cookie = view.getBigUint64(last, true);
      used += offset;
    }

    put(out, used);
    return 0;
  }

  return {
    fd_prestat_get(fd, p) {
      if (fd !== 3 || !preopened) return ${Errno.badFd};

      put(p, 0);
      put(p + 4, root.length);
      return 0;
    },
    fd_prestat_dir_name(fd, p, size) {
      if (fd !== 3 || !preopened) return ${Errno.badFd};
      if (size < root.length) return ${Errno.nameTooLong};

      copy(p, root);
      return 0;
    },
    fd_fdstat_get: suspend((fd, p) => result(["fdstat", fd], p)),
    fd_filestat_get: suspend((fd, p) => result(["stat", fd], p)),
    fd_filestat_set_size: suspend(async (fd, n) => -(await call(["truncate", fd, Number(n)]))),
    fd_close: suspend(async (fd) => {
      if (fd === 3) preopened = false;
      return -(await call(["close", fd]));
    }),
    fd_advise: () => 0,
    fd_tell: suspend((fd, out) => result(["tell", fd], out, put64)),
    fd_seek: suspend((fd, offset, origin, out) =>
      result(["seek", fd, Number(offset), origin], out, put64),
    ),
    fd_readdir: suspend(readdir),
    path_open: suspend((fd, lookup, p, n, flags, base, inherit, fdFlags, out) => {
      const request = ["open", fd, path(p, n), flags, rights(base), rights(inherit), fdFlags];
      return result(request, out, put);
    }),
    path_filestat_get: suspend((fd, flags, p, n, out) => result(["pathstat", fd, path(p, n)], out)),
    path_create_directory: at("mkdir"),
    path_remove_directory: at("rmdir"),
    path_unlink_file: at("unlink"),
    path_rename: suspend(
      async (fd, p, n, target, q, m) =>
        -(await call(["rename", fd, path(p, n), target, path(q, m)])),
    ),
  };
}
`;

const command = String.raw`
async function run(module, input, call) {
  if (!WebAssembly.Suspending || !WebAssembly.promising) {
    throw new Error("WASI requires WebAssembly JSPI");
  }

  const { args, env } = JSON.parse(input);
  const memory = memoryOf(() => instance.exports.memory.buffer);
  const argv = strings(args, memory);
  const environ = strings(env, memory);
  const exit = {};
  let status = 0;

  const wasi = {
    __proto__: null,
    ...ioOf(call, memory),
    ...filesOf(call, memory),
    args_sizes_get: argv.sizes,
    args_get: argv.get,
    environ_sizes_get: environ.sizes,
    environ_get: environ.get,
    random_get(p, n) {
      for (let i = 0; i < n; i += limit) {
        crypto.getRandomValues(memory.bytes(p + i, Math.min(limit, n - i)));
      }
      return 0;
    },
    clock_time_get(id, precision, p) {
      if (id !== 0 && id !== 1) return ${Errno.invalid};

      const now = id === 0 ? Date.now() : performance.now();
      const nanos = BigInt(Math.floor(now)) * 1000000n + BigInt(Math.floor((now % 1) * 1000000));
      memory.put64(p, nanos);
      return 0;
    },
    clock_res_get(id, p) {
      if (id !== 0 && id !== 1) return ${Errno.invalid};

      memory.put64(p, 1000000);
      return 0;
    },
    proc_exit(code) {
      status = code >>> 0;
      throw exit;
    },
    sched_yield: () => 0,
  };

  for (const { name, kind } of WebAssembly.Module.imports(module)) {
    if (kind === "function" && !Object.hasOwn(wasi, name)) wasi[name] = () => ${Errno.notImplemented};
  }

  const instance = new WebAssembly.Instance(module, {
    __proto__: null,
    wasi_snapshot_preview1: wasi,
  });

  try {
    await WebAssembly.promising(instance.exports._start)();
    return 0;
  } catch (error) {
    if (error !== exit) throw error;
    return status;
  }
}
`;

export const adapter = {
  id: "wasi-preview1-v3",
  source: [memory, io, files, command].join("\n"),
};
