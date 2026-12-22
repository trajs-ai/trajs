import type { Context } from "effect";

export type Dependency = Context.Key<any, any> | Context.Key<never, any>;

export type Dependencies = ReadonlyArray<Dependency>;

export type DependencyServices<Deps extends Dependencies> = Context.Service.Identifier<
  Deps[number]
>;
