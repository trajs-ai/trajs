import type { Tool, Toolkit } from "@trajs/core";
import { Context, Effect, Effectable, Layer, type Scope } from "effect";

import type { PluginError } from "#/PluginError.ts";
import type * as ToolRegistry from "#/ToolRegistry.ts";

export const ToolRuntimeTypeId = "~trajs/harness/ToolRuntime";

type Tools = Record<string, Tool.Any>;

export type RuntimeHandler<
  Registry extends ToolRegistry.ToolRegistry,
  Expose extends Tools,
  R = never,
> = (registry: Registry) => Effect.Effect<Toolkit.HandlersFrom<Expose>, PluginError, R>;

export class ToolRuntime<
  Pkg extends string,
  Id extends string,
  Registry extends ToolRegistry.ToolRegistry,
  Expose extends Tools,
> extends Effectable.Class<
  Toolkit.WithHandler<Expose>,
  never,
  ToolRuntime<Pkg, Id, Registry, Expose>
> {
  readonly [ToolRuntimeTypeId]: typeof ToolRuntimeTypeId = ToolRuntimeTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly registry: Registry;
  readonly expose: Toolkit.Toolkit<Expose>;
  private readonly runtimeHandler: Context.Service<
    ToolRuntime<Pkg, Id, Registry, Expose>,
    Toolkit.WithHandler<Expose>
  >;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly registry: Registry;
    readonly expose: Toolkit.Toolkit<Expose>;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.registry = options.registry;
    this.expose = options.expose;
    this.runtimeHandler = Context.Service(`~trajs/harness/ToolRuntime/${this.tag}`);
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  toLayer<R>(
    handler: RuntimeHandler<Registry, Expose, R>,
  ): Layer.Layer<ToolRuntime<Pkg, Id, Registry, Expose>, PluginError, Exclude<R, Scope.Scope>> {
    const handlers = this.expose.toHandlers(Effect.suspend(() => handler(this.registry)));

    const toolkit = handlers.pipe(
      Effect.flatMap((context) => this.expose.pipe(Effect.provideContext(context))),
    );

    return Layer.effect(this.runtimeHandler, toolkit);
  }

  asEffect(): Effect.Effect<
    Toolkit.WithHandler<Expose>,
    never,
    ToolRuntime<Pkg, Id, Registry, Expose>
  > {
    return this.runtimeHandler;
  }
}

export type Any = ToolRuntime<string, string, any, any>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Registry extends ToolRegistry.ToolRegistry,
  Expose extends Tools,
>(
  packageName: Pkg,
  id: Id,
  registry: Registry,
  expose: Toolkit.Toolkit<Expose>,
): ToolRuntime<Pkg, Id, Registry, Expose> => new ToolRuntime({ packageName, id, registry, expose });
