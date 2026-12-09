import { Context, Effect, Layer } from "effect";
import * as AiDecisionModel from "effect/ai/DecisionModel";
import * as AiEmbeddingModel from "effect/ai/EmbeddingModel";
import * as AiLanguageModel from "effect/ai/LanguageModel";
import * as AiModel from "effect/ai/Model";
import * as AiTranscriptionModel from "effect/ai/TranscriptionModel";

declare const RoleTypeId: unique symbol;

// Roles of different kinds must never unify, so `Service` is part of the brand.
export interface Role<Service, Name extends string> {
  readonly [RoleTypeId]: readonly [Service, Name];
}

export interface Model<Service> {
  readonly modelId: string;
  readonly service: Service;
}

export type Key<Service> = Context.Key<Role<Service, string>, Model<Service>>;

// A role is required by its identity, not by the instance bound to it.
export type Requirements<Roles extends ReadonlyArray<Key<unknown>>> = Roles[number]["Identifier"];

// A kind is one AI service; roles of a kind bind that service and nothing else.
export interface Kind<Service> {
  readonly role: <const Pkg extends string, const Name extends string>(
    pkg: Pkg,
    name: Name,
  ) => Context.Service<Role<Service, `${Pkg}/${Name}`>, Model<Service>>;

  // A model may also provide services its kind does not name, like the
  // `EmbeddingModel.Dimensions` every embedding model is built with.
  readonly layer: <Self, Provider extends string, Extra, R>(
    key: Context.Key<Self, Model<Service>>,
    aiModel: AiModel.Model<Provider, Service | Extra, R>,
  ) => Layer.Layer<Self, never, R>;
}

const kind = <Service>(service: Context.Key<Service, Service>): Kind<Service> => ({
  role: <const Pkg extends string, const Name extends string>(pkg: Pkg, name: Name) =>
    Context.Service<Role<Service, `${Pkg}/${Name}`>, Model<Service>>()(`${pkg}/${name}`),

  layer: (key, aiModel) =>
    Layer.effect(
      key,
      Effect.gen(function* () {
        const modelId = yield* AiModel.ModelName;
        const bound = yield* service;

        return { modelId, service: bound };
      }),
    ).pipe(Layer.provide(aiModel)),
});

export const language: Kind<AiLanguageModel.LanguageModel> = kind(AiLanguageModel.LanguageModel);

export const decision: Kind<AiDecisionModel.DecisionModel> = kind(AiDecisionModel.DecisionModel);

export const embedding: Kind<AiEmbeddingModel.EmbeddingModel> = kind(
  AiEmbeddingModel.EmbeddingModel,
);

export const transcription: Kind<AiTranscriptionModel.TranscriptionModel> = kind(
  AiTranscriptionModel.TranscriptionModel,
);

// The official role a `Harness` answers with when a turn declares no `modelId`.
export const Default = language.role("@trajs/harness", "Default");
