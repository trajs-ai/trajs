import { type ExtraExtensionKit, type Response, Session, type Tool, Toolkit } from "@trajs/core";
import { Effect, type Schema, Stream, type Types } from "effect";
import * as AiLanguageModel from "effect/ai/LanguageModel";
import type * as AiModel from "effect/ai/Model";

type ResponseExtra<Extra extends ExtraExtensionKit.Any> = ReturnType<
  typeof Session.ResponsePartBody<Toolkit.Any, Extra>
>["fields"]["extra"];

type Part<P, Extra extends ExtraExtensionKit.Any> = P & {
  readonly extra: ResponseExtra<Extra>["Type"];
};

type WithExtra<A, Extra extends ExtraExtensionKit.Any> = {
  [K in keyof A]: K extends "content" | "reasoning" | "toolCalls" | "toolResults"
    ? A[K] extends Array<infer P>
      ? Array<Part<P, Extra>>
      : never
    : A[K];
};

type Tools = Record<string, Tool.Any>;

type TextOptions<T extends Tools, R = unknown> =
  | (Omit<AiLanguageModel.GenerateTextOptions<{}>, "toolkit"> & { readonly toolkit?: undefined })
  | (Omit<AiLanguageModel.GenerateTextOptions<T>, "toolkit"> & {
      readonly toolkit: Toolkit.WithHandler<T> | Effect.Effect<Toolkit.WithHandler<T>, never, R>;
    });

type Mode<Options> = Options extends { readonly toolkit: object }
  ? AiLanguageModel.ExtractToolParametersMode<Options>
  : AiLanguageModel.ExtractToolParametersModeWithoutToolkit<Options>;

const extend = <A extends object, B extends object>(self: A, fields: B): A & B => {
  const copy: object = Object.create(Object.getPrototypeOf(self));

  return Object.assign(copy, self, fields);
};

export class Model<Extra extends ExtraExtensionKit.Any = ExtraExtensionKit.Empty> {
  private readonly part: <P extends Response.AnyPart>(part: P) => Part<P, Extra>;

  constructor(
    private readonly service: AiLanguageModel.LanguageModel,
    readonly extra: Extra,
    responseExtra: (part: Response.AnyPart) => ResponseExtra<Extra>["~type.make.in"],
  ) {
    const fields = Session.ResponsePartBody({ toolkit: Toolkit.empty, extra }).fields.extra;

    this.part = (part) => extend(part, { extra: fields.make(responseExtra(part)) });
  }

  private readonly withExtra = <A extends { readonly content: Array<Response.AnyPart> }>(
    result: A,
  ): WithExtra<A, Extra> => {
    const content = result.content.map(this.part);

    // SAFETY: Effect derives reasoning, tool calls and tool results by filtering `content` without copying its parts.
    return extend(result, { content }) as WithExtra<A, Extra>;
  };

  generateText<
    const Options extends Types.NoExcessProperties<TextOptions<T>, Options>,
    T extends Tools = {},
  >(
    options: Options & TextOptions<T>,
  ): Effect.Effect<
    WithExtra<AiLanguageModel.GenerateTextResponse<T, Mode<Options>>, Extra>,
    AiLanguageModel.ExtractError<Options>,
    AiLanguageModel.ExtractServices<Options>
  >;
  generateText<T extends Tools, R>(
    options: TextOptions<T, R>,
  ): Effect.Effect<
    WithExtra<AiLanguageModel.GenerateTextResponse<T, Response.ToolParametersMode>, Extra>,
    AiLanguageModel.ExtractError<TextOptions<T, R>>,
    AiLanguageModel.ExtractServices<TextOptions<T, R>>
  > {
    const result =
      options.toolkit === undefined
        ? this.service.generateText(options)
        : this.service.generateText<T, typeof options>(options);

    return result.pipe(Effect.map(this.withExtra));
  }

  generateObject<
    Encoded extends Record<string, unknown>,
    S extends Schema.Encoder<Encoded, unknown>,
    const Options extends Types.NoExcessProperties<
      AiLanguageModel.GenerateObjectOptions<T, S, boolean>,
      Options
    >,
    T extends Tools = {},
  >(
    options: Options &
      AiLanguageModel.GenerateObjectOptions<
        T,
        S,
        false | Extract<Options["allowEmpty" & keyof Options], boolean>
      >,
  ) {
    return this.service
      .generateObject<Encoded, S, Options, T>(options)
      .pipe(Effect.map(this.withExtra));
  }

  streamText<
    const Options extends Types.NoExcessProperties<TextOptions<T>, Options>,
    T extends Tools = {},
  >(
    options: Options & TextOptions<T>,
  ): Stream.Stream<
    Part<Response.StreamPart<T, Mode<Options>>, Extra>,
    AiLanguageModel.ExtractError<Options>,
    AiLanguageModel.ExtractServices<Options>
  >;
  streamText<T extends Tools, R>(options: TextOptions<T, R>) {
    const stream =
      options.toolkit === undefined
        ? this.service.streamText(options)
        : this.service.streamText<T, typeof options>(options);

    return stream.pipe(Stream.map(this.part));
  }
}

export const make = <const Provider extends string, R, Extra extends ExtraExtensionKit.Any>(
  model: AiModel.Model<Provider, AiLanguageModel.LanguageModel, R>,
  options: {
    readonly extra: Extra;
    readonly responseExtra: (part: Response.AnyPart) => ResponseExtra<Extra>["~type.make.in"];
  },
) =>
  extend(model, {
    service: AiLanguageModel.LanguageModel.pipe(
      Effect.map((lm) => new Model(lm, options.extra, options.responseExtra)),
    ),
  });
