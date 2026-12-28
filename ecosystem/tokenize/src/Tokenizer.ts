import { Effect, Layer } from "effect";
import { type Prompt, Tokenizer } from "effect/ai";
import { DEFAULT_ENCODING, modelToEncodingMap } from "gpt-tokenizer/mapping";

import { messageContributions, tokenizeError } from "#/internal/contribution.ts";

type Encode = (text: string) => Array<number>;

const encodePrompt = (prompt: Prompt.Prompt, encode: Encode): Array<number> => {
  let ids: Array<number> | undefined;

  for (const message of prompt.content) {
    for (const contribution of messageContributions(message)) {
      if (contribution.kind === "media") continue;

      const tokens = encode(contribution.text);

      if (ids === undefined) {
        ids = tokens;
      } else {
        for (const token of tokens) ids.push(token);
      }
    }
  }

  return ids ?? [];
};

const makeTokenizer = (module: string, encode: Encode): Tokenizer.Service =>
  Tokenizer.make({
    tokenize: (prompt) =>
      Effect.try({
        try: () => encodePrompt(prompt, encode),
        catch: tokenizeError(module),
      }),
  });

export const layerAnthropic: Layer.Layer<Tokenizer.Tokenizer> = Layer.effect(
  Tokenizer.Tokenizer,
  Effect.acquireRelease(
    Effect.promise(async () => (await import("@anthropic-ai/tokenizer")).getTokenizer()),
    (tokenizer) => Effect.sync(() => tokenizer.free()),
  ).pipe(
    Effect.map((tokenizer) =>
      makeTokenizer("AnthropicTokenizer", (text) => {
        const normalized = text.normalize("NFKC");

        return Array.from(tokenizer.encode(normalized, "all"));
      }),
    ),
  ),
);

const encodingsByModel = new Map(Object.entries(modelToEncodingMap));

const encodings = {
  cl100k_base: () => import("gpt-tokenizer/encoding/cl100k_base"),
  gpt2: () => import("gpt-tokenizer/encoding/gpt2"),
  o200k_base: () => import("gpt-tokenizer/encoding/o200k_base"),
  o200k_harmony: () => import("gpt-tokenizer/encoding/o200k_harmony"),
  p50k_base: () => import("gpt-tokenizer/encoding/p50k_base"),
  p50k_edit: () => import("gpt-tokenizer/encoding/p50k_edit"),
  r50k_base: () => import("gpt-tokenizer/encoding/r50k_base"),
};

export const layerOpenAi = (options: {
  readonly model: string;
}): Layer.Layer<Tokenizer.Tokenizer> => {
  const encoding = encodingsByModel.get(options.model) ?? DEFAULT_ENCODING;

  return Layer.effect(
    Tokenizer.Tokenizer,
    Effect.promise(encodings[encoding]).pipe(
      Effect.map(({ encode }) => makeTokenizer("OpenAiTokenizer", encode)),
    ),
  );
};
