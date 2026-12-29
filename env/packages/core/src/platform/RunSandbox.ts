import { Array, Context, Data, Effect, Layer, Struct, Types } from "effect";

import type * as Network from "#/build/Network.ts";
import type * as Resources from "#/build/Resources.ts";
import type { Snapshot } from "#/build/Snapshot.ts";
import * as Template from "#/build/Template.ts";

type Capability = Resources.Capability | Network.Capability;

const RoleTypeId: unique symbol = Symbol("@trajs/env/platform/Sandbox/Role");

export interface Role<Name extends string> {
  readonly [RoleTypeId]: Name;
  readonly name: Name;
}

declare const CapabilitiesTypeId: unique symbol;

export interface Identifier<Name extends string, C extends Capability> {
  readonly role: Name;
  readonly [CapabilitiesTypeId]: C;
}

export interface CreateOptions<C extends Capability> extends Template.Run<
  C & Resources.Capability,
  C & Network.Capability
> {}

export interface Sandbox<C extends Capability> {
  readonly create: (
    snapshot: Snapshot,
  ) => (options: CreateOptions<C>) => Effect.Effect<string, Error>;
  readonly createFromTemplate: Sandbox<C>["create"];
}

export interface Platform<Cs extends ReadonlyArray<Capability>> {
  readonly capabilities: Cs;
  readonly create: Sandbox<Cs[number]>["create"];
}

export class Unsupported extends Data.TaggedError("SandboxPlatformUnsupported")<{
  readonly missing: ReadonlyArray<Capability>;
}> {
  override get message(): string {
    return "The sandbox platform lacks " + this.missing.join(", ") + ".";
  }
}

const keyOf = (name: string): string => "@trajs/env/platform/Sandbox/" + encodeURIComponent(name);

export const role = <const Name extends string>(name: Name): Role<Name> => ({
  [RoleTypeId]: name,
  name,
});

export const DefaultRole = role("Default");

export const RunSandbox = <
  const Name extends string = typeof DefaultRole.name,
  const Cs extends ReadonlyArray<Capability> = [],
>(
  // SAFETY: The default role is used only when the caller leaves the role generic at its default.
  role: Role<Name> = DefaultRole as Role<Name>,
  ..._capabilities: Cs
): Context.Key<Identifier<Name, Cs[number]>, Sandbox<Cs[number]>> =>
  Context.Service<Identifier<Name, Cs[number]>, Sandbox<Cs[number]>>(keyOf(role.name));

export const runSandbox =
  <const Name extends string = typeof DefaultRole.name>(
    snapshot: Snapshot,
    options?: { readonly role?: Role<Name> },
  ) =>
  <R extends Resources.Capability = never, N extends Network.Capability = never>(
    template: Template.Run<R, N>,
  ): Effect.Effect<string, Error, Identifier<Name, R | N>> =>
    RunSandbox<Name, ReadonlyArray<R | N>>(options?.role).pipe(
      Effect.flatMap((sandbox) => sandbox.createFromTemplate(snapshot)(template)),
    );

export const Platform = <const Cs extends ReadonlyArray<Capability>>(
  options: Readonly<{
    capabilities: Cs;
    create: Sandbox<Types.NoInfer<Cs[number]>>["create"];
  }>,
): Platform<Cs> => options;

const makeLayer = <const Name extends string, const Cs extends ReadonlyArray<Capability>>(
  role: Role<Name>,
  platform: Platform<Cs>,
): Layer.Layer<Identifier<Name, Cs[number]>, never, never> => {
  const create: Sandbox<Cs[number]>["create"] = (snapshot) => (options) => {
    const run = Struct.pick(options, ["resources", "network"]);
    const missing = Array.difference(Template.requirements(run).run, platform.capabilities);

    return Array.isArrayNonEmpty(missing)
      ? Effect.fail(new Unsupported({ missing }))
      : platform.create(snapshot)(run);
  };

  return Layer.succeed(RunSandbox(role, ...platform.capabilities), {
    create,
    createFromTemplate: create,
  });
};

export function layer<const Cs extends ReadonlyArray<Capability>>(
  platform: Platform<Cs>,
): Layer.Layer<Identifier<typeof DefaultRole.name, Cs[number]>, never, never>;
export function layer<const Name extends string, const Cs extends ReadonlyArray<Capability>>(
  role: Role<Name>,
  platform: Platform<Cs>,
): Layer.Layer<Identifier<Name, Cs[number]>, never, never>;
export function layer(
  roleOrPlatform: Role<string> | Platform<ReadonlyArray<Capability>>,
  maybePlatform?: Platform<ReadonlyArray<Capability>>,
) {
  if (maybePlatform === undefined && "capabilities" in roleOrPlatform) {
    return makeLayer(DefaultRole, roleOrPlatform);
  }

  if (maybePlatform !== undefined && "name" in roleOrPlatform) {
    return makeLayer(roleOrPlatform, maybePlatform);
  }

  throw new Error("Expected a platform and an optional role.");
}
