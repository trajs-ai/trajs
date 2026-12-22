import type * as AiLanguageModel from "effect/ai/LanguageModel";

export class Model {
  readonly languageModel: AiLanguageModel.LanguageModel;

  constructor(languageModel: AiLanguageModel.LanguageModel) {
    this.languageModel = languageModel;
  }
}
