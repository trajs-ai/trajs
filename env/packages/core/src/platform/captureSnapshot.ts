import { Array, Context, Data, Effect, Layer, Types } from "effect";

import {
  type Capability,
  type Capture,
  type Profile,
  requirements,
  type Snapshot,
  supports,
} from "#/build/Snapshot.ts";
import type { Sandbox } from "#/platform/Sandbox.ts";

const RoleTypeId: unique symbol = Symbol("@trajs/env/platform/Snapshot/Role");

export interface Role<Name extends string> {
  readonly [RoleTypeId]: Name;
  readonly name: Name;
}

declare const CapabilitiesTypeId: unique symbol;

export interface Identifier<Name extends string, C extends Capability> {
  readonly role: Name;
  readonly [CapabilitiesTypeId]: C;
}

export interface CaptureSnapshot<C extends Capability> {
  readonly capture: (sandbox: Sandbox) => (options: Capture<C>) => Effect.Effect<Snapshot, Error>;
}

export interface Platform<Cs extends ReadonlyArray<Capability>> extends CaptureSnapshot<
  Cs[number]
> {
  readonly capabilities: Cs;
  readonly profiles: ReadonlyArray<Profile>;
}

export class Unsupported extends Data.TaggedError("SnapshotPlatformUnsupported")<{
  readonly missing: ReadonlyArray<Capability>;
}> {
  override get message(): string {
    return Array.isReadonlyArrayNonEmpty(this.missing)
      ? "The snapshot platform lacks " + this.missing.join(", ") + "."
      : "No snapshot profile supports this capture.";
  }
}

const keyOf = (name: string): string => "@trajs/env/platform/Snapshot/" + encodeURIComponent(name);

export const role = <const Name extends string>(name: Name): Role<Name> => ({
  [RoleTypeId]: name,
  name,
});

export const DefaultRole = role("Default");

export const CaptureSnapshot = <
  const Name extends string = typeof DefaultRole.name,
  const Cs extends ReadonlyArray<Capability> = [],
>(
  // SAFETY: The default role is used only when the caller leaves the role generic at its default.
  role: Role<Name> = DefaultRole as Role<Name>,
  ..._capabilities: Cs
): Context.Key<Identifier<Name, Cs[number]>, CaptureSnapshot<Cs[number]>> =>
  Context.Service<Identifier<Name, Cs[number]>, CaptureSnapshot<Cs[number]>>(keyOf(role.name));

export const captureSnapshot =
  (sandbox: Sandbox) =>
  <C extends Capability>(
    options: Capture<C>,
  ): Effect.Effect<Snapshot, Error, Identifier<typeof DefaultRole.name, C>> =>
    CaptureSnapshot<typeof DefaultRole.name, ReadonlyArray<C>>().pipe(
      Effect.flatMap((service) => service.capture(sandbox)(options)),
    );

export const Platform = <const Cs extends ReadonlyArray<Capability>>(
  options: Readonly<{
    capabilities: Cs;
    profiles: ReadonlyArray<Profile>;
    capture: CaptureSnapshot<Types.NoInfer<Cs[number]>>["capture"];
  }>,
): Platform<Cs> => options;

const makeLayer = <const Name extends string, const Cs extends ReadonlyArray<Capability>>(
  role: Role<Name>,
  platform: Platform<Cs>,
): Layer.Layer<Identifier<Name, Cs[number]>, never, never> =>
  Layer.succeed(CaptureSnapshot(role, ...platform.capabilities), {
    capture: (sandbox) => (options) => {
      const missing = requirements(options).filter(
        (requirement) => !platform.capabilities.includes(requirement),
      );

      return Array.isArrayNonEmpty(missing) ||
        !platform.profiles.some((profile) => supports(profile)(options))
        ? Effect.fail(new Unsupported({ missing }))
        : platform.capture(sandbox)(options);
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
