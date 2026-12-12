import { Array, Effect } from "effect";

import { BuildError } from "#/BuildError.ts";
import type { Capability } from "#/Capability.ts";
import { Snapshot } from "#/Snapshot.ts";
import * as Template from "#/Template.ts";

export interface BuildOptions {
  // The name the provider stores the snapshot under, when the provider lets the
  // caller choose one.
  readonly tag?: string | undefined;

  // The directory the copy sources of the template resolve against.
  readonly context?: string | undefined;

  // Patterns in `.dockerignore` syntax excluded from the context.
  readonly ignore?: ReadonlyArray<string> | undefined;

  // Pull credentials for the base image. They stay here and never in the
  // template, because a template is serialized.
  readonly registry?: Registry | undefined;

  // What the provider may allocate for the build machine, when it builds
  // somewhere other than the caller's.
  readonly resources?: Resources | undefined;
}

export interface Registry {
  readonly username: string;
  readonly password: string;
}

export interface Resources {
  readonly cpuCount?: number | undefined;
  readonly memoryMB?: number | undefined;
  readonly diskMB?: number | undefined;
}

// What a backend executes, and what a build asks of it: the capability parameter
// is the set a build may name, so a template demanding more is a compile error at
// the call instead of a failure the caller has to check for.
export interface Builder<C extends Capability> {
  // What this backend executes; a template that asks for more is refused before
  // the backend starts.
  readonly capabilities: ReadonlyArray<C>;

  readonly build: <T extends C>(
    template: Template.Template<T>,
    options?: BuildOptions,
  ) => Effect.Effect<Snapshot, BuildError>;
}

// The gate sits in the constructor instead of in each backend, so no backend can
// forget it: a backend declares what it executes and its `build` accepts only
// templates that stay inside that declaration. A template read back from a
// trajectory carries no capability in its type, so the runtime check stays and is
// what such a template meets.
export const make = <const Cs extends ReadonlyArray<Capability>>(
  execute: (
    template: Template.Template<Capability>,
    options?: BuildOptions,
  ) => Effect.Effect<Snapshot, BuildError>,
  options: { readonly capabilities: Cs },
): Builder<Cs[number]> => {
  const capabilities = options.capabilities;

  return {
    capabilities,
    build: (template, buildOptions) => {
      const missing = Template.requirements(template).filter(
        (requirement) => !capabilities.some((declared) => declared === requirement),
      );

      return Array.isArrayNonEmpty(missing)
        ? Effect.fail(BuildError.unsupported(missing))
        : execute(template, buildOptions);
    },
  };
};
