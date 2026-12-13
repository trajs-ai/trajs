import { ExtraExtensionKit } from "@trajs/core";
import { Context, Effect, Layer } from "effect";
import * as AiDecisionModel from "effect/ai/DecisionModel";
import * as AiEmbeddingModel from "effect/ai/EmbeddingModel";
import * as AiLanguageModel from "effect/ai/LanguageModel";
import * as AiModel from "effect/ai/Model";
import * as AiTranscriptionModel from "effect/ai/TranscriptionModel";

import * as LanguageModel from "#/Model.ts";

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
export interface Kind<Service, KindName extends string> {
  // The runtime key carries the kind, so the same `pkg/name` in two kinds
  // cannot share a slot.
  readonly role: <const Pkg extends string, const Name extends string>(
    pkg: Pkg,
    name: Name,
  ) => Context.Service<Role<Service, `${Pkg}/${KindName}/${Name}`>, Model<Service>>;

  // A model may also provide services its kind does not name, like the
  // `EmbeddingModel.Dimensions` every embedding model is built with.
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

function languageLayer<Self, Provider extends string, R, Extra extends ExtraExtensionKit.Any>(
  key: Context.Service<Self, Model<LanguageModel.Model<Extra>>>,
  model:
    | ReturnType<typeof LanguageModel.make<Provider, R, NoInfer<Extra>>>
    | (ExtraExtensionKit.Empty extends Extra
        ? AiModel.Model<Provider, AiLanguageModel.LanguageModel, R>
        : never),
): Layer.Layer<Self, never, R>;
function languageLayer<Self, Provider extends string, R>(
  key: Context.Key<Self, Model<LanguageModel.Model>>,
  model: AiModel.Model<Provider, AiLanguageModel.LanguageModel, R> & {
    readonly service?: Effect.Effect<LanguageModel.Model, never, AiLanguageModel.LanguageModel>;
  },
) {
  const service =
    model.service ??
    AiLanguageModel.LanguageModel.pipe(
      Effect.map((lm) => new LanguageModel.Model(lm, ExtraExtensionKit.empty, () => ({}))),
    );

  return bind(key, service, model);
}

export const language = {
  role: <
    const Pkg extends string,
    const Name extends string,
    Extra extends ExtraExtensionKit.Any = ExtraExtensionKit.Empty,
  >(
    pkg: Pkg,
    name: Name,
    _extra?: Extra,
  ) =>
    Context.Service<
      Role<LanguageModel.Model<Extra>, `${Pkg}/language/${Name}`>,
      Model<LanguageModel.Model<Extra>>
    >()(`${pkg}/language/${name}`),

  layer: languageLayer,
};

export const decision = kind("decision", AiDecisionModel.DecisionModel);

export const embedding = kind("embedding", AiEmbeddingModel.EmbeddingModel);

export const transcription = kind("transcription", AiTranscriptionModel.TranscriptionModel);

// The official role a `Harness` answers with when a turn declares no `modelId`.
export const Default = language.role("@trajs/harness", "Default");
