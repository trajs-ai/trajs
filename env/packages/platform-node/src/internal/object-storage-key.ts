import { ObjectStorageEnv } from "@trajs/env";
import { Effect } from "effect";

// A key becomes one file name, so it scrambles into a single path segment.
export const nameOf = (key: string): string => Buffer.from(key, "utf8").toString("base64url");

export const keyOf = (name: string): string => Buffer.from(name, "base64url").toString("utf8");

// Keys order in UTF-8 byte order, as S3 lists them.
export const compareKeys = (left: string, right: string): number =>
  Buffer.compare(Buffer.from(left, "utf8"), Buffer.from(right, "utf8"));

// No file name stands for the empty key.
export const pathOf =
  (root: string) =>
  (key: string): Effect.Effect<string, ObjectStorageEnv.ObjectStorageError> =>
    key === ""
      ? Effect.fail(ObjectStorageEnv.ObjectStorageError.invalidKey(key))
      : Effect.succeed(`${root}/${nameOf(key)}`);
