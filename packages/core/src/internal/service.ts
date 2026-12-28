import type { Context } from "effect";

export type Dependencies = ReadonlyArray<Context.Service.Any>;

export type DependencyServices<Deps extends Dependencies> = Deps[number]["Identifier"];
