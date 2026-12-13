import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { Effect, Option, Schema } from "effect";
import { parse as parseToml } from "smol-toml";

// A server listens on the shared address unless its own table states another.
// Running two servers at once therefore needs only the second table.
const Server = Schema.Struct({
  port: Schema.optionalKey(Schema.Int),
  host: Schema.optionalKey(Schema.String),
});

export type Server = typeof Server.Type;

export const RpcConfig = Schema.Struct({
  port: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(8484))),
  host: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed("0.0.0.0"))),
  fileHandle: Schema.optionalKey(Server),
  filesystem: Schema.optionalKey(Server),
  terminal: Schema.optionalKey(Server),
});

export type RpcConfig = typeof RpcConfig.Type;

export const defaultPath = join(homedir(), ".config", "trajs", "env", "rpc.toml");

export class RpcConfigError extends Schema.TaggedError<
  RpcConfigError,
  { readonly brand: unique symbol }
>()("RpcConfigError", {
  path: Schema.String,
  reason: Schema.String,
}) {
  override get message(): string {
    return `RPC config '${this.path}': ${this.reason}`;
  }
}

const reasonOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

const isMissing = (cause: unknown): boolean =>
  cause instanceof Error && "code" in cause && cause.code === "ENOENT";

const readText = (path: string): Effect.Effect<Option.Option<string>, RpcConfigError> =>
  Effect.tryPromise({
    try: async () => {
      try {
        return Option.some(await readFile(path, "utf8"));
      } catch (cause) {
        // The default path need not exist, so a missing file states no config.
        if (isMissing(cause)) {
          return Option.none<string>();
        }

        throw cause;
      }
    },
    catch: (cause) => new RpcConfigError({ path, reason: reasonOf(cause) }),
  });

// A missing file reads as the empty table, so every setting falls back to its
// default.
const inputOf = (path: string): Effect.Effect<unknown, RpcConfigError> =>
  readText(path).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed<unknown>({}),
        onSome: (text) =>
          Effect.try({
            try: () => parseToml(text),
            catch: (cause) => new RpcConfigError({ path, reason: reasonOf(cause) }),
          }),
      }),
    ),
  );

export const read = (path: string): Effect.Effect<RpcConfig, RpcConfigError> =>
  inputOf(path).pipe(
    // A misspelled setting is a mistake, so it fails instead of being ignored.
    Effect.flatMap(Schema.decodeUnknownEffect(RpcConfig, { onExcessProperty: "error" })),
    Effect.mapError((error) =>
      error instanceof RpcConfigError ? error : new RpcConfigError({ path, reason: error.message }),
    ),
  );
