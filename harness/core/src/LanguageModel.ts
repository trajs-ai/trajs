import { Context, Effect, Layer } from "effect";
import * as AiLanguageModel from "effect/ai/LanguageModel";
import * as AiModel from "effect/ai/Model";

// Declared per module: a language role must not satisfy a decision role.
declare const RoleTypeId: unique symbol;

export interface Role<Name extends string> {
  readonly [RoleTypeId]: Name;
}

export interface Model {
  readonly modelId: string;
  readonly languageModel: AiLanguageModel.LanguageModel;
}

export const role = <const Pkg extends string, const Name extends string>(pkg: Pkg, name: Name) =>
  Context.Service<Role<`${Pkg}/${Name}`>, Model>()(`${pkg}/${name}`);

// A list of roles is typed by this, so keys of different roles stay distinct.
export type RoleKey = Context.Key<Role<string>, Model>;

export const layer = <Self, Provider extends string, R>(
  key: Context.Key<Self, Model>,
  aiModel: AiModel.Model<Provider, AiLanguageModel.LanguageModel, R>,
): Layer.Layer<Self, never, R> =>
  Layer.effect(
    key,
    Effect.gen(function* () {
      const modelId = yield* AiModel.ModelName;
      const languageModel = yield* AiLanguageModel.LanguageModel;

      return { modelId, languageModel };
    }),
  ).pipe(Layer.provide(aiModel));
