import { Array, Context, Effect, Layer, Types } from "effect";

import * as BuildContext from "#/build/BuildContext.ts";
import { BuildError } from "#/build/BuildError.ts";
import type * as Containerfile from "#/build/Containerfile.ts";
import type * as Resources from "#/build/Resources.ts";
import type { Snapshot } from "#/build/Snapshot.ts";
import * as Template from "#/build/Template.ts";

type Capability = Containerfile.Capability | Resources.Capability;

export interface BuildOptions<R extends Resources.Capability = Resources.Capability> {
  readonly tag?: string | undefined;
  readonly context?: BuildContext.BuildContext | undefined;
  readonly registry?: Registry | undefined;
  readonly resources?: Resources.Resources<R> | undefined;
}

export interface Registry {
  readonly username: string;
  readonly password: string;
}

const RoleTypeId: unique symbol = Symbol("@trajs/env/platform/Image/Role");

export interface Role<Name extends string> {
  readonly [RoleTypeId]: Name;
  readonly name: Name;
}

declare const CapabilitiesTypeId: unique symbol;

export interface Identifier<Name extends string, C extends Capability> {
  readonly role: Name;
  readonly [CapabilitiesTypeId]: C;
}

type TemplateOptions = Pick<BuildOptions, "tag" | "registry">;

export interface Image<C extends Capability> {
  readonly build: <T extends C & Containerfile.Capability>(
    containerfile: Containerfile.Containerfile<T>,
    options?: BuildOptions<C & Resources.Capability>,
  ) => Effect.Effect<Snapshot, BuildError>;
  readonly buildFromTemplate: (
    template: Template.Build<C & Containerfile.Capability, C & Resources.Capability>,
    options?: TemplateOptions,
  ) => Effect.Effect<Snapshot, BuildError>;
}

export interface Platform<Cs extends ReadonlyArray<Capability>> {
  readonly capabilities: Cs;
  readonly build: Image<Cs[number]>["build"];
}

const keyOf = (name: string): string => "@trajs/env/platform/Image/" + encodeURIComponent(name);

export const role = <const Name extends string>(name: Name): Role<Name> => ({
  [RoleTypeId]: name,
  name,
});

export const DefaultRole = role("Default");

export const BuildImage = <
  const Name extends string = typeof DefaultRole.name,
  const Cs extends ReadonlyArray<Capability> = [],
>(
  // SAFETY: The default role is used only when the caller leaves the role generic at its default.
  role: Role<Name> = DefaultRole as Role<Name>,
  ..._capabilities: Cs
): Context.Key<Identifier<Name, Cs[number]>, Image<Cs[number]>> =>
  Context.Service<Identifier<Name, Cs[number]>, Image<Cs[number]>>(keyOf(role.name));

export const buildImage = <
  C extends Containerfile.Capability,
  R extends Resources.Capability = never,
  const Name extends string = typeof DefaultRole.name,
>(
  template: Template.Build<C, R>,
  { role, ...options }: TemplateOptions & { readonly role?: Role<Name> } = {},
): Effect.Effect<Snapshot, BuildError, Identifier<Name, C | R>> =>
  BuildImage<Name, ReadonlyArray<C | R>>(role).pipe(
    Effect.flatMap((image) => image.buildFromTemplate(template, options)),
  );

type Build<C extends Capability> = (
  containerfile: Containerfile.Containerfile<C & Containerfile.Capability>,
  options: BuildOptions<C & Resources.Capability> & { readonly context: BuildContext.BuildContext },
) => Effect.Effect<Snapshot, BuildError>;

export const Platform = <const Cs extends ReadonlyArray<Capability>>({
  capabilities,
  build,
}: Readonly<{
  capabilities: Cs;
  build: Build<Types.NoInfer<Cs[number]>>;
}>): Platform<Cs> => ({
  capabilities,
  build: (containerfile, options) =>
    build(containerfile, { ...options, context: options?.context ?? BuildContext.empty }),
});

const makeLayer = <const Name extends string, const Cs extends ReadonlyArray<Capability>>(
  role: Role<Name>,
  platform: Platform<Cs>,
): Layer.Layer<Identifier<Name, Cs[number]>, never, never> => {
  const build: Image<Cs[number]>["build"] = (containerfile, options) => {
    const required = Template.requirements({
      containerfile,
      buildResources: options?.resources,
    }).build;

    const missing = Array.difference(required, platform.capabilities);

    return Array.isArrayNonEmpty(missing)
      ? Effect.fail(BuildError.unsupported(missing))
      : platform.build(containerfile, options);
  };

  return Layer.succeed(BuildImage(role, ...platform.capabilities), {
    build,
    buildFromTemplate: ({ containerfile, context, buildResources }, options) =>
      build(containerfile, { ...options, context, resources: buildResources }),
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
