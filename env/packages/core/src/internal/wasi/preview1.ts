import { Match, Option, Schema } from "effect";

import type { FileSystemError } from "#/FileSystemError.ts";
import type { Entry, Info } from "#/FileSystemTypes.ts";

export const maxBytes = 64 * 1024;
export const allRights = 0x3fffffff;

export const FileType = { device: 2, directory: 3, file: 4 } as const;

export const OpenFlag = { create: 1, directory: 2, exclusive: 4, truncate: 8 };
export const FdFlag = { append: 1 };

export const Right = {
  read: 1 << 1,
  seek: 1 << 2,
  tell: 1 << 5,
  write: 1 << 6,
  createDirectory: 1 << 9,
  createFile: 1 << 10,
  open: 1 << 13,
  readDirectory: 1 << 14,
  renameSource: 1 << 16,
  renameTarget: 1 << 17,
  pathStat: 1 << 18,
  pathSetSize: 1 << 19,
  stat: 1 << 21,
  setSize: 1 << 22,
  removeDirectory: 1 << 25,
  unlink: 1 << 26,
};

// Host replies carry bytes, a non-negative result or a negated Preview 1 errno.
export const Errno = {
  access: 2,
  badFd: 8,
  exists: 20,
  invalid: 28,
  io: 29,
  isDirectory: 31,
  nameTooLong: 37,
  notFound: 44,
  notImplemented: 52,
  notDirectory: 54,
  notEmpty: 55,
  notSupported: 58,
  pipe: 64,
  illegalSeek: 70,
  notCapable: 76,
};

export const errno = ({ reason }: FileSystemError) =>
  Match.value(reason).pipe(
    Match.tag("FileSystemNotFound", () => Errno.notFound),
    Match.tag("FileSystemAlreadyExists", () => Errno.exists),
    Match.tag("FileSystemTypeMismatch", ({ expected }) =>
      expected === "file" ? Errno.isDirectory : Errno.notDirectory,
    ),
    Match.tag("FileSystemDirectoryNotEmpty", () => Errno.notEmpty),
    Match.tag("FileSystemPermissionDenied", () => Errno.access),
    Match.tag("FileSystemInvalidPath", () => Errno.invalid),
    Match.orElse(() => Errno.io),
  );

const int = Schema.Int;

const Request = Schema.Union([
  Schema.Tuple([Schema.Literals(["close", "stat", "fdstat", "tell"]), int]),
  Schema.Tuple([Schema.Literals(["read", "truncate"]), int, int]),
  Schema.Tuple([Schema.Literal("write"), int, Schema.Uint8Array]),
  Schema.Tuple([Schema.Literal("seek"), int, int, int]),
  Schema.Tuple([Schema.Literal("readdir"), int, int, int]),
  Schema.Tuple([Schema.Literals(["mkdir", "rmdir", "unlink", "pathstat"]), int, Schema.String]),
  Schema.Tuple([Schema.Literal("rename"), int, Schema.String, int, Schema.String]),
  Schema.Tuple([Schema.Literal("open"), int, Schema.String, int, int, int, int]),
]);

export type Request = typeof Request.Type;

export const isRequest = Schema.is(Request);

export const fdstat = (type: number, flags: number, rights: number, inherit: number) => {
  const data = new Uint8Array(24);
  const view = new DataView(data.buffer);
  view.setUint8(0, type);
  view.setUint16(2, flags, true);
  view.setUint32(8, rights, true);
  view.setUint32(16, inherit, true);

  return data;
};

export const stat = (inode: number, info?: Info) => {
  const data = new Uint8Array(64);
  const view = new DataView(data.buffer);
  view.setUint32(8, inode, true);
  view.setUint8(16, info ? FileType[info.type] : FileType.device);
  view.setUint32(24, 1, true);
  view.setBigUint64(32, BigInt(info?.size ?? 0), true);

  if (info && Option.isSome(info.modifiedAt)) {
    const nanos = BigInt(info.modifiedAt.value.getTime()) * 1_000_000n;

    for (const offset of [40, 48, 56]) view.setBigUint64(offset, nanos, true);
  }

  return data;
};

const encoder = new TextEncoder();
export const direntSize = 24;

export const readdir = (entries: ReadonlyArray<Entry>, start: number, size: number) => {
  // The final directory entry may end partway through its header.
  const data = new Uint8Array(size + direntSize);
  const view = new DataView(data.buffer);
  let position = 0;

  for (let index = start; index < entries.length && position < size; index++) {
    const entry = entries[index];
    const name = encoder.encode(entry.name);
    view.setUint32(position, index + 1, true);
    view.setUint32(position + 16, name.length, true);
    view.setUint8(position + 20, FileType[entry.type]);
    position += direntSize;

    if (position >= size) break;
    data.set(name.subarray(0, size - position), position);
    position += name.length;
  }

  return data.subarray(0, Math.min(position, size));
};
