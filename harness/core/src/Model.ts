import { Context, Effect, Layer } from "effect";
import * as LanguageModel from "effect/ai/LanguageModel";
import * as AiModel from "effect/ai/Model";

declare const RoleTypeId: unique symbol;

export interface Role<Name extends string> {
  readonly [RoleTypeId]: Name;
}

export interface Model {
  readonly modelId: string;
  readonly languageModel: LanguageModel.LanguageModel;
}

export const role = <const Pkg extends string, const Name extends string>(pkg: Pkg, name: Name) =>
  Context.Service<Role<`${Pkg}/${Name}`>, Model>()(`${pkg}/${name}`);

export const layer = <Self, Provider extends string, R>(
  key: Context.Key<Self, Model>,
  aiModel: AiModel.Model<Provider, LanguageModel.LanguageModel, R>,
): Layer.Layer<Self, never, R> =>
  Layer.effect(
    key,
    Effect.gen(function* () {
      const modelId = yield* AiModel.ModelName;
      const languageModel = yield* LanguageModel.LanguageModel;

      return { modelId, languageModel };
    }),
  ).pipe(Layer.provide(aiModel));
