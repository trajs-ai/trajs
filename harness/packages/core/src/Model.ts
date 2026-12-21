import type { ExtraExtensionKit, Response, SessionParts, Toolkit } from "@trajs/core";
import { Struct } from "effect";
import type * as AiLanguageModel from "effect/ai/LanguageModel";

type ResponseExtra<Extra extends ExtraExtensionKit.Any> = ReturnType<
  typeof SessionParts.ResponsePartBody<Toolkit.Any, Extra>
>["fields"]["extra"];

type Part<P, Extra extends ExtraExtensionKit.Any> = Struct.Assign<
  P,
  { readonly extra: ResponseExtra<Extra>["Type"] }
>;

export class Model<Extra extends ExtraExtensionKit.Any = ExtraExtensionKit.Empty> {
  readonly languageModel: AiLanguageModel.LanguageModel;
  readonly extra: Extra;
  readonly withExtra: <P extends Response.AnyPart>(part: P) => Part<P, Extra>;

  constructor(
    languageModel: AiLanguageModel.LanguageModel,
    extra: Extra,
    responseExtra: (part: Response.AnyPart) => ResponseExtra<Extra>["Type"],
  ) {
    this.languageModel = languageModel;
    this.extra = extra;
    this.withExtra = (part) => Struct.assign(part, { extra: responseExtra(part) });
  }
}
