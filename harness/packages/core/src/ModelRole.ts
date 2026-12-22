import { Context, Effect, Layer, Option } from "effect";
import * as AiDecisionModel from "effect/ai/DecisionModel";
import * as AiEmbeddingModel from "effect/ai/EmbeddingModel";
import * as AiLanguageModel from "effect/ai/LanguageModel";
import * as AiModel from "effect/ai/Model";
import * as AiTranscriptionModel from "effect/ai/TranscriptionModel";

import * as LanguageModel from "#/Model.ts";

declare const RoleTypeId: unique symbol;

export interface Role<Service, Name extends string> {
  readonly [RoleTypeId]: readonly [Service, Name];
}

export interface Model<Service> {
  readonly modelId: string;
  readonly service: Service;
}

export type Key<Service> = Context.Key<Role<Service, string>, Model<Service>>;

export type Requirements<Roles extends ReadonlyArray<Key<unknown>>> = Roles[number]["Identifier"];

export interface Kind<Service, KindName extends string> {
  readonly role: <const Pkg extends string, const Name extends string>(
    pkg: Pkg,
    name: Name,
  ) => Context.Service<Role<Service, `${Pkg}/${KindName}/${Name}`>, Model<Service>>;

  readonly layer: <Self, Provider extends string, Extra, R>(
    key: Context.Key<Self, Model<Service>>,
    aiModel: AiModel.Model<Provider, Service | Extra, R>,
  ) => Layer.Layer<Self, never, R>;
}

const bind = <Self, Service, Provides, R>(
  key: Context.Key<Self, Model<Service>>,
  service: Effect.Effect<Service, never, Provides>,
  model: Layer.Layer<Provides | AiModel.ModelName, never, R>,
) =>
  Layer.effect(key, Effect.all({ modelId: AiModel.ModelName, service })).pipe(Layer.provide(model));

const kind = <Service, const KindName extends string>(
  kindName: KindName,
  service: Context.Key<Service, Service>,
): Kind<Service, KindName> => ({
  role: <const Pkg extends string, const Name extends string>(pkg: Pkg, name: Name) =>
    Context.Service<Role<Service, `${Pkg}/${KindName}/${Name}`>, Model<Service>>()(
      `${pkg}/${kindName}/${name}`,
    ),

  layer: (key, aiModel) => bind(key, service, aiModel),
});

const languageLayer = <Self, Provider extends string, R>(
  key: Context.Service<Self, Model<LanguageModel.Model>>,
  model: AiModel.Model<Provider, AiLanguageModel.LanguageModel, R>,
): Layer.Layer<Self, never, R> => {
  const service = AiLanguageModel.LanguageModel.pipe(
    Effect.map((languageModel) => new LanguageModel.Model(languageModel)),
  );

  return bind(key, service, model);
};

export const language = {
  role: <const Pkg extends string, const Name extends string>(pkg: Pkg, name: Name) =>
    Context.Service<
      Role<LanguageModel.Model, `${Pkg}/language/${Name}`>,
      Model<LanguageModel.Model>
    >()(`${pkg}/language/${name}`),

  layer: languageLayer,
};

export const Default = language.role("@trajs/harness", "Default");

export interface Registry {
  readonly default: Model<LanguageModel.Model>;
  readonly get: (modelId: string) => Option.Option<Model<LanguageModel.Model>>;
}

export const Registry = Context.Service<Registry, Registry>()("@trajs/harness/ModelRole/Registry");

export const registry = <const Roles extends ReadonlyArray<Key<LanguageModel.Model>>>(
  ...roles: Roles
): Layer.Layer<Registry, never, typeof Default.Identifier | Requirements<Roles>> =>
  Layer.effect(
    Registry,
    Effect.gen(function* () {
      const defaultModel = yield* Default;
      const registered = yield* Effect.forEach(roles, (role) => role);

      const models = new Map<string, Model<LanguageModel.Model>>([
        [defaultModel.modelId, defaultModel],
      ]);

      for (const model of registered) models.set(model.modelId, model);

      return {
        default: defaultModel,
        get: (modelId) => {
          const model = models.get(modelId);

          return model === undefined ? Option.none() : Option.some(model);
        },
      };
    }),
  );

export const decision = kind("decision", AiDecisionModel.DecisionModel);

export const embedding = kind("embedding", AiEmbeddingModel.EmbeddingModel);

export const transcription = kind("transcription", AiTranscriptionModel.TranscriptionModel);
