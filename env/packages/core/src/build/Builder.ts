import { Array, Effect, SchemaIssue } from "effect";

import { BuildError } from "#/build/BuildError.ts";
import type { Capability } from "#/build/Capability.ts";
import * as Resources from "#/build/Resources.ts";
import { Snapshot } from "#/build/Snapshot.ts";
import * as Template from "#/build/Template.ts";

export interface BuildOptions<C extends Capability = Capability> {
  readonly tag?: string | undefined;

  readonly context?: string | undefined;

  readonly ignore?: ReadonlyArray<string> | undefined;

  readonly registry?: Registry | undefined;

  readonly resources?: Resources.Resources<Extract<C, Resources.Capability>> | undefined;
}

export interface Registry {
  readonly username: string;
  readonly password: string;
}

export interface Builder<C extends Capability> {
  readonly capabilities: ReadonlyArray<C>;

  readonly build: <T extends C>(
    template: Template.Template<T>,
    options?: BuildOptions<C>,
  ) => Effect.Effect<Snapshot, BuildError>;
}

export const make = <const Cs extends ReadonlyArray<Capability>>(
  execute: (
    template: Template.Template<Capability>,
    options?: BuildOptions,
  ) => Effect.Effect<Snapshot["artifact"], BuildError>,
  options: { readonly capabilities: Cs },
): Builder<Cs[number]> => {
  const capabilities = options.capabilities;

  return {
    capabilities,
    build: (template, buildOptions) => {
      const resources = buildOptions?.resources;

      const required = [
        ...Template.requirements(template),
        ...(resources === undefined ? [] : Resources.requirements(resources)),
      ];

      const missing = required.filter(
        (requirement) => !capabilities.some((declared) => declared === requirement),
      );

      return Array.isArrayNonEmpty(missing)
        ? Effect.fail(BuildError.unsupported(missing))
        : execute(template, buildOptions).pipe(
            Effect.flatMap((artifact) =>
              Snapshot.makeEffect({ artifact, start: template.start }).pipe(
                Effect.mapError((issue) =>
                  BuildError.failed(SchemaIssue.makeFormatterDefault()(issue)),
                ),
              ),
            ),
          );
    },
  };
};
