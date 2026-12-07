import { Context, Effect, Layer } from "effect";
import * as AiDecisionModel from "effect/ai/DecisionModel";
import * as AiModel from "effect/ai/Model";

// Declared per module: a decision role must not satisfy a language role.
declare const RoleTypeId: unique symbol;

export interface Role<Name extends string> {
  readonly [RoleTypeId]: Name;
}

export interface Model {
  readonly modelId: string;
  readonly decisionModel: AiDecisionModel.DecisionModel;
}

export const role = <const Pkg extends string, const Name extends string>(pkg: Pkg, name: Name) =>
  Context.Service<Role<`${Pkg}/${Name}`>, Model>()(`${pkg}/${name}`);

export const layer = <Self, Provider extends string, R>(
  key: Context.Key<Self, Model>,
  aiModel: AiModel.Model<Provider, AiDecisionModel.DecisionModel, R>,
): Layer.Layer<Self, never, R> =>
  Layer.effect(
    key,
    Effect.gen(function* () {
      const modelId = yield* AiModel.ModelName;
      const decisionModel = yield* AiDecisionModel.DecisionModel;

      return { modelId, decisionModel };
    }),
  ).pipe(Layer.provide(aiModel));
