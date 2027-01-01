import {
  Array,
  Context,
  Data,
  Effect,
  Layer,
  Option,
  Schema,
  type Scope,
  type Types,
} from "effect";

import type { CommandEnv } from "#/CommandEnv.ts";
import type { FileEnv } from "#/FileEnv.ts";
import type { FileSystemEnv } from "#/FileSystemEnv.ts";
import type { FileSystemWatchEnv } from "#/FileSystemWatchEnv.ts";
import type { FileTransferEnv } from "#/FileTransferEnv.ts";
import type { ObjectStorageEnv } from "#/ObjectStorageEnv.ts";
import type { ObjectStorageWriteEnv } from "#/ObjectStorageWriteEnv.ts";
import type { Role } from "#/platform/RunSandbox.ts";
import type { PortEnv } from "#/PortEnv.ts";
import type { ProcessEnv } from "#/ProcessEnv.ts";
import type { PtyEnv } from "#/PtyEnv.ts";
import type { ShellEnv } from "#/ShellEnv.ts";

export const SandboxId = Schema.String.pipe(Schema.brand("SandboxId"));

export type SandboxId = typeof SandboxId.Type;

export interface Sandbox<in R = never> {
  readonly id: SandboxId;
  readonly services: Context.Context<R>;
}

type Key =
  | typeof CommandEnv
  | typeof FileEnv
  | typeof FileSystemEnv
  | typeof FileSystemWatchEnv
  | typeof FileTransferEnv
  | typeof ObjectStorageEnv
  | typeof ObjectStorageWriteEnv
  | typeof PortEnv
  | typeof ProcessEnv
  | typeof PtyEnv
  | typeof ShellEnv;

type Contains<Ks, K> = Ks extends readonly [infer Head, ...infer Tail]
  ? [Head] extends [K]
    ? true
    : Contains<Tail, K>
  : false;

// A conditional list only guarantees the keys present in every branch.
type Guaranteed<Ks, K extends Key = Key> = K extends Key
  ? false extends Contains<Ks, K>
    ? never
    : K["Identifier"]
  : never;

declare const CapabilitiesTypeId: unique symbol;

export interface Identifier<Name extends string, R> {
  readonly role: Name;
  readonly [CapabilitiesTypeId]: R;
}

export class Unsupported extends Data.TaggedError("SandboxUnsupported")<{
  readonly missing: ReadonlyArray<string>;
}> {
  override get message(): string {
    return "The sandbox lacks " + this.missing.join(", ") + ".";
  }
}

type Connect<R> = (id: SandboxId) => Effect.Effect<Sandbox<R>, Error, Scope.Scope>;

type Keys = ReadonlyArray<Context.Key<Key["Identifier"], Key["Service"]>>;

type Platform = (
  keys: Keys,
) => Effect.Effect<(id: SandboxId) => Layer.Layer<never, Error>, Unsupported>;

const platform = <Name extends string, R>(role: Role<Name>) =>
  Context.Service<Identifier<Name, R>, Platform>(
    "@trajs/env/platform/Sandbox/services/" + encodeURIComponent(role.name),
  );

export const require = <const Name extends string, const Ks extends ReadonlyArray<Key>>(
  role: Role<Name>,
  ...keys: Ks
): Effect.Effect<
  Connect<Guaranteed<Ks>>,
  Unsupported,
  Identifier<Name, Ks[number]["Identifier"]>
> =>
  Effect.gen(function* () {
    const select = yield* platform<Name, Ks[number]["Identifier"]>(role);
    const required: Keys = Array.dedupeWith(keys, (a, b) => a.key === b.key);
    const build = yield* select(required);

    const connect: Connect<Guaranteed<Ks>> = Effect.fnUntraced(function* (id) {
      const context = yield* build(id).pipe(Layer.build);
      const missing = Array.empty<string>();

      for (const key of required) {
        if (Option.isNone(Context.getOption(context, key))) missing.push(key.key);
      }

      if (Array.isArrayNonEmpty(missing)) return yield* new Unsupported({ missing });

      // SAFETY: Every requested key was found, including all statically guaranteed keys.
      return { id, services: context as Context.Context<Guaranteed<Ks>> };
    });

    return connect;
  });

type Service<R, K extends Key = Key> = K extends Key
  ? { readonly key: K; readonly layer: Layer.Layer<K["Identifier"], Error, R> }
  : never;

export const service = <K extends Key, R>(
  key: K,
  layer: Layer.Layer<Types.NoInfer<K["Identifier"]>, Error, R>,
) => ({ key, layer }) as const;

type Provided<Ss extends ReadonlyArray<Service<unknown>>> = Guaranteed<{
  [I in keyof Ss]: Ss[I]["key"];
}>;

export const layer = <
  const Name extends string,
  R,
  const Ss extends ReadonlyArray<Service<Types.NoInfer<R>>>,
>(
  role: Role<Name>,
  {
    connect,
    services,
  }: Readonly<{
    connect: (id: SandboxId) => Layer.Layer<R, Error>;
    services: Ss;
  }>,
): Layer.Layer<Identifier<Name, Provided<Ss>>> => {
  const registry = new Map<string, Layer.Layer<never, Error, R>>();

  for (const { key, layer } of services) {
    if (registry.has(key.key)) throw new Error("Duplicate sandbox service " + key.key + ".");

    const selected = layer.pipe(
      Layer.flatMap((context: Context.Context<never>) =>
        context.pipe(Context.pick(key), Layer.succeedContext),
      ),
    );

    registry.set(key.key, selected);
  }

  return Layer.succeed(platform<Name, Provided<Ss>>(role), (keys) => {
    const selected = Array.empty<Layer.Layer<never, Error, R>>();
    const missing = Array.empty<string>();

    for (const { key } of keys) {
      const layer = registry.get(key);

      if (layer === undefined) missing.push(key);
      else selected.push(layer);
    }

    if (Array.isArrayNonEmpty(missing)) return Effect.fail(new Unsupported({ missing }));

    if (!Array.isArrayNonEmpty(selected)) return Effect.succeed(() => Layer.empty);

    const env = Layer.mergeAll(...selected);

    return Effect.succeed((id) => env.pipe(Layer.provide(connect(id)), Layer.fresh));
  });
};
