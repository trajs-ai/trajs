import { Context, Data, Effect, Layer } from "effect";
import type * as AiLanguageModel from "effect/ai/LanguageModel";

import * as ModelRole from "#/ModelRole.ts";

export class ModelNotFound extends Data.TaggedError("ModelNotFound")<{
  readonly modelId: string;
}> {
  override get message(): string {
    return `No model is registered with id '${this.modelId}'`;
  }
}

export class ModelRegistry extends Context.Service<
  ModelRegistry,
  {
    readonly get: (
      modelId?: string,
    ) => Effect.Effect<ModelRole.Model<AiLanguageModel.LanguageModel>, ModelNotFound>;
  }
>()("@trajs/harness/ModelRegistry") {}

export const make = <
  const Roles extends ReadonlyArray<ModelRole.Key<AiLanguageModel.LanguageModel>>,
>(
  ...roles: Roles
): Layer.Layer<
  ModelRegistry,
  never,
  typeof ModelRole.Default.Identifier | ModelRole.Requirements<Roles>
> =>
  Layer.effect(
    ModelRegistry,
    Effect.gen(function* () {
      const defaultModel = yield* ModelRole.Default;
      const registered = yield* Effect.forEach(roles, (role) => role);

      const models = new Map<string, ModelRole.Model<AiLanguageModel.LanguageModel>>([
        [defaultModel.modelId, defaultModel],
      ]);

      for (const model of registered) models.set(model.modelId, model);

      return {
        get: (modelId) =>
          Effect.gen(function* () {
            if (modelId === undefined) return defaultModel;

            const model = models.get(modelId);

            if (model === undefined) return yield* new ModelNotFound({ modelId });

            return model;
          }),
      };
    }),
  );
