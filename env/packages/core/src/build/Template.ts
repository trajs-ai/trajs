import { Data, type Pipeable } from "effect";

import * as BuildContext from "#/build/BuildContext.ts";
import * as Containerfile from "#/build/Containerfile.ts";
import * as Network from "#/build/Network.ts";
import * as Resources from "#/build/Resources.ts";

export interface Build<
  C extends Containerfile.Capability = Containerfile.Capability,
  R extends Resources.Capability = Resources.Capability,
> {
  readonly containerfile: Containerfile.Containerfile<C>;
  readonly context?: BuildContext.BuildContext | undefined;
  readonly buildResources?: Resources.Resources<R> | undefined;
}

export interface Run<
  R extends Resources.Capability = Resources.Capability,
  N extends Network.Capability = Network.Capability,
> {
  readonly resources?: Resources.Resources<R>;
  readonly network?: Network.Network<N>;
}

export interface Template<
  C extends Containerfile.Capability = never,
  B extends Resources.Capability = never,
  R extends Resources.Capability = never,
  N extends Network.Capability = never,
>
  extends Build<C, B>, Run<R, N>, Pipeable.Pipeable {
  readonly context: BuildContext.BuildContext;
}

export type Any = Template<
  Containerfile.Capability,
  Resources.Capability,
  Resources.Capability,
  Network.Capability
>;

export type Requirements<T extends Any> = {
  readonly build: T extends Build<infer C, infer B> ? C | B : never;
  readonly run: T extends Run<infer R, infer N> ? R | N : never;
};

export const make = <
  C extends Containerfile.Capability,
  B extends Resources.Capability = never,
  R extends Resources.Capability = never,
  N extends Network.Capability = never,
>({
  containerfile,
  context = BuildContext.empty,
  buildResources,
  resources,
  network,
}: Build<C, B> & Run<R, N>): Template<C, B, R, N> =>
  new Data.Class({ containerfile, context, buildResources, resources, network });

type Capabilities = {
  readonly build: ReadonlyArray<Containerfile.Capability | Resources.Capability>;
  readonly run: ReadonlyArray<Resources.Capability | Network.Capability>;
};

export const requirements = ({
  containerfile,
  buildResources,
  resources,
  network,
}: Partial<Build> & Run): Capabilities => {
  const build = containerfile === undefined ? [] : Containerfile.requirements(containerfile);
  const run = resources === undefined ? [] : Resources.requirements(resources);

  return {
    build:
      buildResources === undefined
        ? build
        : [...build, ...Resources.requirements(buildResources)].sort(),
    run: network === undefined ? run : [...run, ...Network.requirements(network)].sort(),
  };
};
