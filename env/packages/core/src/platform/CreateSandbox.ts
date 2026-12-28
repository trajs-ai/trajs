import { Array, Context, Data, Effect, Layer, Types } from "effect";

import type { Capability } from "#/build/Capability.ts";
import * as Network from "#/build/Network.ts";
import * as Resources from "#/build/Resources.ts";
import type { Snapshot } from "#/build/Snapshot.ts";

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

export interface CreateOptions<C extends Capability> {
  readonly resources?: Resources.Resources<Extract<C, Resources.Capability>>;
  readonly network?: Network.Network<Extract<C, Network.Capability>>;
}

export interface Sandbox<C extends Capability> {
  readonly create: (
    snapshot: Snapshot,
  ) => (options: CreateOptions<C>) => Effect.Effect<string, Error>;
}

export interface Platform<Cs extends ReadonlyArray<Capability>> extends Sandbox<Cs[number]> {
  readonly capabilities: Cs;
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

export const CreateSandbox = <
  const Name extends string = typeof DefaultRole.name,
  const Cs extends ReadonlyArray<Capability> = [],
>(
  // SAFETY: The default role is used only when the caller leaves the role generic at its default.
  role: Role<Name> = DefaultRole as Role<Name>,
  ..._capabilities: Cs
): Context.Key<Identifier<Name, Cs[number]>, Sandbox<Cs[number]>> =>
  Context.Service<Identifier<Name, Cs[number]>, Sandbox<Cs[number]>>(keyOf(role.name));

export const Platform = <const Cs extends ReadonlyArray<Capability>>(
  options: Readonly<{
    capabilities: Cs;
    create: Sandbox<Types.NoInfer<Cs[number]>>["create"];
  }>,
): Platform<Cs> => options;

const makeLayer = <const Name extends string, const Cs extends ReadonlyArray<Capability>>(
  role: Role<Name>,
  platform: Platform<Cs>,
): Layer.Layer<Identifier<Name, Cs[number]>, never, never> =>
  Layer.succeed(CreateSandbox(role, ...platform.capabilities), {
    create: (snapshot) => (options) => {
      const required = [
        ...(options.resources === undefined ? [] : Resources.requirements(options.resources)),
        ...(options.network === undefined ? [] : Network.requirements(options.network)),
      ];

      const missing = required.filter(
        (requirement) => !platform.capabilities.some((capability) => capability === requirement),
      );

      return Array.isArrayNonEmpty(missing)
        ? Effect.fail(new Unsupported({ missing }))
        : platform.create(snapshot)(options);
    },
  });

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
