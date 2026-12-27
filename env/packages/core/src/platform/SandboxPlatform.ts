import { Context, Data, Effect, Layer, Types } from "effect";

import type { Capability } from "#/build/Capability.ts";
import * as Network from "#/build/Network.ts";
import * as Resources from "#/build/Resources.ts";

export namespace SandboxPlatform {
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
    readonly create: (options: CreateOptions<C>) => Effect.Effect<string, Error>;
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

  export const Service = <const Name extends string, const Cs extends ReadonlyArray<Capability>>(
    role: Role<Name>,
    ..._capabilities: Cs
  ): Context.Key<Identifier<Name, Cs[number]>, Sandbox<Cs[number]>> =>
    Context.Service<Identifier<Name, Cs[number]>, Sandbox<Cs[number]>>(keyOf(role.name));

  export const Platform = <const Cs extends ReadonlyArray<Capability>>(
    options: Readonly<{
      capabilities: Cs;
      create: Sandbox<Types.NoInfer<Cs[number]>>["create"];
    }>,
  ): Platform<Cs> => options;

  export const layer = <const Name extends string, const Cs extends ReadonlyArray<Capability>>(
    role: Role<Name>,
    platform: Platform<Cs>,
  ): Layer.Layer<Identifier<Name, Cs[number]>, never, never> =>
    Layer.succeed(Service(role, ...platform.capabilities), {
      create: (options) => {
        const required = [
          ...(options.resources === undefined ? [] : Resources.requirements(options.resources)),
          ...(options.network === undefined ? [] : Network.requirements(options.network)),
        ];

        const missing = required.filter(
          (requirement) => !platform.capabilities.some((capability) => capability === requirement),
        );

        return missing.length > 0
          ? Effect.fail(new Unsupported({ missing }))
          : platform.create(options);
      },
    });
}
