import type { Tool, Toolkit } from "@trajs/core";
import { Effect, Effectable } from "effect";

import type { PluginError } from "#/PluginError.ts";

export const ToolPluginTypeId = "~trajs/harness/ToolPlugin";

type Tools = Record<string, Tool.Any>;

// A handler may need services, so a declaration writes them as an effect.
type Handlers<Expose extends Tools, R = never> = Effect.Effect<
  Toolkit.HandlersFrom<Expose>,
  PluginError,
  R
>;

// A plugin receives a toolkit with an execution surface, which makes it the
// runtime of those tools, and exposes the executable toolkit the harness gets.
// Exposing another set lets one tool stand in for the received ones, and its
// handlers run them through `receive`.
export class ToolPlugin<
  Pkg extends string,
  Id extends string,
  Expose extends Tools,
  Receive extends Tools = Expose,
  R = never,
> extends Effectable.Class<Toolkit.WithHandler<Expose>, PluginError, R> {
  readonly [ToolPluginTypeId]: typeof ToolPluginTypeId = ToolPluginTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly expose: Toolkit.Toolkit<Expose>;
  readonly receive?: Toolkit.WithHandler<Receive>;
  readonly handlers: Handlers<Expose, R>;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly expose: Toolkit.Toolkit<Expose>;
    readonly receive?: Toolkit.WithHandler<Receive>;
    readonly handlers: Handlers<Expose, R>;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.expose = options.expose;
    this.receive = options.receive;
    this.handlers = options.handlers;
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<Toolkit.WithHandler<Expose>, PluginError, R> {
    const { expose, handlers } = this;

    // The exposed toolkit provides the handlers it was given, so a tool call
    // needs nothing once the plugin is yielded.
    return handlers.pipe(
      Effect.flatMap((built) => expose.pipe(Effect.provide(expose.toLayer(built)))),
    );
  }
}

export type Any = ToolPlugin<string, string, Tools, Tools, any>;

// A plugin declares the toolkit it exposes, and names the runtime it received
// only when its handlers run tools of another plugin.
export const make = <
  const Pkg extends string,
  const Id extends string,
  Expose extends Tools,
  Receive extends Tools = Expose,
  RHandler = never,
>(
  packageName: Pkg,
  id: Id,
  expose: Toolkit.Toolkit<Expose>,
  options: {
    readonly receive?: Toolkit.WithHandler<Receive>;
    readonly handlers: Handlers<Expose, RHandler>;
  },
): ToolPlugin<Pkg, Id, Expose, Receive, RHandler> =>
  new ToolPlugin({
    packageName,
    id,
    expose,
    receive: options.receive,
    handlers: options.handlers,
  });
