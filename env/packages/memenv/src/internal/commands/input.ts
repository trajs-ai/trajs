import { resolve } from "node:path/posix";

import type { FileSystemError, FileSystemTypes } from "@trajs/env";
import { Bytes, type Stdio, Stream } from "effect";
import type { PlatformError } from "effect/PlatformError";

import type { Storage } from "#/internal/storage.ts";

export type Input = Stream.Stream<Uint8Array, FileSystemError | PlatformError>;

interface Operand {
  readonly path: string;
  readonly stream?: Input;
}

export const input = (io: Stdio.Stdio, directory: string, name: string): Operand => {
  const path = resolve(directory, name);

  if (name === "-" || path === "/dev/stdin") return { path, stream: io.stdin };

  if (path === "/dev/null") return { path, stream: Stream.empty };

  return { path };
};

interface Block {
  readonly data: Uint8Array;
  readonly firstLine?: number;
}

export interface Line {
  readonly data: Uint8Array;
  readonly number: number;
}

export const lines = <R>(source: Stream.Stream<Block, FileSystemError | PlatformError, R>) =>
  source.pipe(
    Stream.mapAccum(
      () => ({ pending: new Array<Uint8Array>(), number: 1 }),
      (state, { data, firstLine }) => {
        const output: Array<Line> = [];
        let start = 0;

        state.number = firstLine ?? state.number;

        for (let i = data.indexOf(10); i >= 0; i = data.indexOf(10, start)) {
          const part = data.subarray(start, i + 1);
          const line = state.pending.length ? Bytes.concat([...state.pending, part]) : part;

          output.push({ number: state.number++, data: line });
          state.pending.length = 0;
          start = i + 1;
        }

        if (start < data.length) state.pending.push(data.subarray(start));

        return [state, output];
      },
      {
        onHalt: ({ pending, number }) =>
          pending.length ? [{ number, data: Bytes.concat(pending) }] : [],
      },
    ),
  );

export const walk = (
  files: Storage,
  directory: string,
  root: string,
  type?: FileSystemTypes.EntryType,
  depth?: number,
  size?: string,
) => {
  const path = resolve(directory, root);

  return files.walk(path, type, depth, size).pipe(
    Stream.map((entry) => {
      if (entry === path) return root;

      const suffix = entry.slice(path === "/" ? 0 : path.length);

      return root.replace(/\/$/, "") + suffix;
    }),
  );
};
