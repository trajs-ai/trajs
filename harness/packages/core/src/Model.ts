import { ExtensionKits, type Session, type SessionFile } from "@trajs/core";
import { Effect, Effectable } from "effect";
import type * as AiLanguageModel from "effect/ai/LanguageModel";

import type * as ModelRole from "#/ModelRole.ts";
import type { PluginError } from "#/PluginError.ts";

export const ModelTypeId = "~trajs/harness/Model";

// A session part carries the values of the kits its reader declares.
type SessionView<
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any,
> = ExtensionKits.Merge<[Consume, Produce]>;

// A model answers one session with the response it produces. Its consume kit is
// what it reads, and its produce kit states the tools its response may call and
// the extra fields it carries.
export type Respond<
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any,
  R = never,
> = (
  session: SessionFile.SessionFile<SessionView<Consume, Produce>>,
) => Effect.Effect<Session.ResponsePart<Produce["toolkit"], Produce["extra"]>, PluginError, R>;

// An author writes the handler as an effect, because answering needs the model
// its role binds, which yielding the model provides.
type RespondEffect<
  Consume extends ExtensionKits.Any,
  Produce extends ExtensionKits.Any,
  Role extends ModelRole.Key<AiLanguageModel.LanguageModel>,
  R = never,
> = Effect.Effect<Respond<Consume, Produce, ModelRole.Requirements<[Role]>>, PluginError, R>;

// A model holds the handler its author wrote, and yields it with its role bound,
// so the requirements of building it are the requirements of yielding it.
export class Model<
  Pkg extends string,
  Id extends string,
  Role extends ModelRole.Key<AiLanguageModel.LanguageModel>,
  Produce extends ExtensionKits.Any,
  Consume extends ExtensionKits.Any = ExtensionKits.Empty,
  R = never,
> extends Effectable.Class<
  Respond<Consume, Produce>,
  PluginError,
  R | ModelRole.Requirements<[Role]>
> {
  readonly [ModelTypeId]: typeof ModelTypeId = ModelTypeId;

  readonly packageName: Pkg;
  readonly id: Id;
  readonly role: Role;
  readonly produce: Produce;
  readonly consume: Consume;
  readonly respond: RespondEffect<Consume, Produce, Role, R>;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly role: Role;
    readonly produce: Produce;
    readonly consume: Consume;
    readonly respond: RespondEffect<Consume, Produce, Role, R>;
  }) {
    super();

    this.packageName = options.packageName;
    this.id = options.id;
    this.role = options.role;
    this.produce = options.produce;
    this.consume = options.consume;
    this.respond = options.respond;
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  asEffect(): Effect.Effect<
    Respond<Consume, Produce>,
    PluginError,
    R | ModelRole.Requirements<[Role]>
  > {
    const { respond } = this;

    return Effect.all([respond, Effect.context<ModelRole.Requirements<[Role]>>()]).pipe(
      // The role's binding is provided here, so answering needs nothing once the
      // model is yielded.
      Effect.map(
        ([handler, role]) =>
          (session: SessionFile.SessionFile<SessionView<Consume, Produce>>) =>
            handler(session).pipe(Effect.provideContext(role)),
      ),
    );
  }
}

export type Any = Model<string, string, any, ExtensionKits.Any, ExtensionKits.Any, any>;

// A model declares the role it answers through and the kits it produces, and
// the kit it reads only when it reads one, so a declaration names `consume` only
// when it consumes something.
export const make = <
  const Pkg extends string,
  const Id extends string,
  Produce extends ExtensionKits.Any,
  Role extends ModelRole.Key<AiLanguageModel.LanguageModel>,
  Consume extends ExtensionKits.Any = ExtensionKits.Empty,
  RHandler = never,
>(
  packageName: Pkg,
  id: Id,
  produce: Produce,
  options: {
    readonly role: Role;
    readonly consume?: Consume;
    readonly respond: RespondEffect<Consume, Produce, Role, RHandler>;
  },
): Model<Pkg, Id, Role, Produce, Consume, RHandler> =>
  new Model({
    packageName,
    id,
    produce,
    role: options.role,
    // SAFETY: an omitted consume kit merges no key, so the empty kit stands in
    // for any `Consume` a declaration leaves out.
    consume: (options.consume ?? ExtensionKits.empty) as Consume,
    respond: options.respond,
  });
