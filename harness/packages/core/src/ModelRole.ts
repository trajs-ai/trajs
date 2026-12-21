import { ExtraExtensionKit, type Response, type SessionParts, type Toolkit } from "@trajs/core";
import { Context, Effect, Layer } from "effect";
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

type ResponseExtra<Extra extends ExtraExtensionKit.Any> = ReturnType<
  typeof SessionParts.ResponsePartBody<Toolkit.Any, Extra>
>["fields"]["extra"];

type LanguageOptions<Extra extends ExtraExtensionKit.Any> = {
  readonly extra: Extra;
  readonly responseExtra: (part: Response.AnyPart) => ResponseExtra<Extra>["Type"];
};

function languageLayer<Self, Provider extends string, R, Extra extends ExtraExtensionKit.Any>(
  key: Context.Service<Self, Model<LanguageModel.Model<Extra>>>,
  model: AiModel.Model<Provider, AiLanguageModel.LanguageModel, R>,
  options: LanguageOptions<Extra>,
): Layer.Layer<Self, never, R>;
function languageLayer<Self, Provider extends string, R>(
  key: Context.Service<Self, Model<LanguageModel.Model>>,
  model: AiModel.Model<Provider, AiLanguageModel.LanguageModel, R>,
): Layer.Layer<Self, never, R>;
function languageLayer<Self, Provider extends string, R>(
  key: Context.Key<Self, Model<LanguageModel.Model>>,
  model: AiModel.Model<Provider, AiLanguageModel.LanguageModel, R>,
  options?: LanguageOptions<ExtraExtensionKit.Any>,
) {
  const service = AiLanguageModel.LanguageModel.pipe(
    Effect.map((languageModel) =>
      options === undefined
        ? new LanguageModel.Model(languageModel, ExtraExtensionKit.empty, () => ({}))
        : new LanguageModel.Model(languageModel, options.extra, options.responseExtra),
    ),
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

export const Default = language.role("@trajs/harness", "Default");
