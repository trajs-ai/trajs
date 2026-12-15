import { Array, Effect, SchemaIssue } from "effect";

import { BuildError } from "#/BuildError.ts";
import type { Capability } from "#/Capability.ts";
import { Snapshot } from "#/Snapshot.ts";
import * as Template from "#/Template.ts";

export interface BuildOptions {
  readonly tag?: string | undefined;

  readonly context?: string | undefined;

  readonly ignore?: ReadonlyArray<string> | undefined;

  readonly registry?: Registry | undefined;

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

export interface Builder<C extends Capability> {
  readonly capabilities: ReadonlyArray<C>;

  readonly build: <T extends C>(
    template: Template.Template<T>,
    options?: BuildOptions,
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
      const missing = Template.requirements(template).filter(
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
