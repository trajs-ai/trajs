import { Data, type Pipeable, Schema } from "effect";

import * as BuildContext from "#/build/BuildContext.ts";
import * as Containerfile from "#/build/Containerfile.ts";
import * as Network from "#/build/Network.ts";
import * as Resources from "#/build/Resources.ts";

const Command = Schema.TupleWithRest(Schema.Tuple([Schema.NonEmptyString]), [Schema.String]);

const Ready = Schema.TaggedUnion({
  Command: { cmd: Command },
  File: { path: Schema.NonEmptyString },
  Process: { name: Schema.NonEmptyString },
  Port: { port: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 })) },
  URL: {
    url: Schema.NonEmptyString,
    status: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 100, maximum: 599 }))),
  },
  Delay: { seconds: Schema.Finite.check(Schema.isGreaterThan(0)) },
});

const Start = Schema.Struct({ cmd: Command, ready: Schema.optionalKey(Ready) });

export interface Build<
  C extends Containerfile.Capability = Containerfile.Capability,
  R extends Resources.Capability = Resources.Capability,
> {
  readonly containerfile: Containerfile.Containerfile<C>;
  readonly context?: BuildContext.BuildContext | undefined;
  readonly start?: typeof Start.Type | undefined;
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
  start,
  buildResources,
  resources,
  network,
}: Build<C, B> & Run<R, N>): Template<C, B, R, N> =>
  new Data.Class({
    containerfile,
    context,
    start: start === undefined ? undefined : Start.make(start),
    buildResources,
    resources,
    network,
  });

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
