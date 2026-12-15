import { ObjectStorageEnv } from "@trajs/env";
import { Effect } from "effect";

export const nameOf = (key: string): string => Buffer.from(key, "utf8").toString("base64url");

export const keyOf = (name: string): string => Buffer.from(name, "base64url").toString("utf8");

export const compareKeys = (left: string, right: string): number =>
  Buffer.compare(Buffer.from(left, "utf8"), Buffer.from(right, "utf8"));

export const pathOf =
  (root: string) =>
  (key: string): Effect.Effect<string, ObjectStorageEnv.ObjectStorageError> =>
    key === ""
      ? Effect.fail(ObjectStorageEnv.ObjectStorageError.invalidKey(key))
      : Effect.succeed(`${root}/${nameOf(key)}`);
