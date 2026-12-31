import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { Effect, Option, Schema } from "effect";
import { parse as parseToml } from "smol-toml";

export const RedConfig = Schema.Struct({
  port: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(8484))),
  host: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed("0.0.0.0"))),
});

export type RedConfig = typeof RedConfig.Type;

export const defaultPath = join(homedir(), ".config", "trajs", "red.toml");

export class RedConfigError extends Schema.TaggedError<
  RedConfigError,
  { readonly brand: unique symbol }
>()("RedConfigError", {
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

const readText = (path: string): Effect.Effect<Option.Option<string>, RedConfigError> =>
  Effect.tryPromise({
    try: async () => {
      try {
        return Option.some(await readFile(path, "utf8"));
      } catch (cause) {
        if (isMissing(cause)) {
          return Option.none<string>();
        }

        throw cause;
      }
    },
    catch: (cause) => new RedConfigError({ path, reason: reasonOf(cause) }),
  });

const inputOf = (path: string): Effect.Effect<unknown, RedConfigError> =>
  readText(path).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed<unknown>({}),
        onSome: (text) =>
          Effect.try({
            try: () => parseToml(text),
            catch: (cause) => new RedConfigError({ path, reason: reasonOf(cause) }),
          }),
      }),
    ),
  );

export const read = (path: string): Effect.Effect<RedConfig, RedConfigError> =>
  inputOf(path).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(RedConfig, { onExcessProperty: "error" })),
    Effect.mapError((error) =>
      error instanceof RedConfigError ? error : new RedConfigError({ path, reason: error.message }),
    ),
  );
