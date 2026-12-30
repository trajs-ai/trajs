import { type ExtensionKits, Prompt, type Session, TrajectoryError } from "@trajs/core";
import { Effect, Predicate } from "effect";
import type { Tokenizer } from "effect/ai";

import { messageContributions, tokenizeError } from "#/internal/contribution.ts";
import { mediaTokens } from "#/internal/media.ts";
import type { Options } from "#/Tokenize.ts";

const emptyCounts = () => ({ text: 0, reasoning: 0, toolCall: 0, toolResult: 0, media: 0 });

type Counts = ReturnType<typeof emptyCounts>;

const countMessage = (tokenizer: Tokenizer.Service, options: Options) =>
  Effect.fnUntraced(function* (message: Prompt.Message) {
    const count = emptyCounts();

    const contributions = yield* Effect.try({
      try: () => messageContributions(message),
      catch: tokenizeError("Tokenize"),
    });

    for (const contribution of contributions) {
      if (contribution.kind === "media") {
        count.media += mediaTokens(contribution.part, options.media);
      } else {
        const ids = yield* tokenizer.tokenize(contribution.text);

        count[contribution.kind] += ids.length;
      }
    }

    return count;
  });

type Content = Exclude<Session.SessionParts<ExtensionKits.Empty>, Session.AnyMetricPart>;

export const makeCounter = (tokenizer: Tokenizer.Service, options: Options) => {
  const measure = countMessage(tokenizer, options);
  const cache = new WeakMap<Prompt.Message, Counts>();

  let messages: Array<Prompt.Message> = [];
  let total = emptyCounts();
  let counted = 0;

  return Effect.fnUntraced(function* (part: Content) {
    if (Predicate.isTagged(part, "Response")) {
      messages.push(...Prompt.fromResponseParts([part.response]).content);
    } else {
      const { patch, prompt } = part.event;

      if (patch !== undefined && patch.length > 0) {
        const rewritten = yield* Effect.try({
          try: () => Prompt.applyPatch(Prompt.fromMessages(messages), patch),
          // SAFETY: Prompt.applyPatch throws PatchError for invalid operations.
          catch: (error) => TrajectoryError.promptPatch(error as Prompt.PatchError),
        });

        messages = Array.from(rewritten.content);
        total = emptyCounts();
        counted = 0;
      }

      if (prompt !== undefined) {
        for (const message of prompt.content) messages.push(message);
      }
    }

    // Advance only after a successful count so a later patch can remove a failed message.
    for (; counted < messages.length; counted++) {
      const message = messages[counted];

      let current = cache.get(message);

      if (current === undefined) {
        current = yield* measure(message);
        cache.set(message, current);
      }

      total.text += current.text;
      total.reasoning += current.reasoning;
      total.toolCall += current.toolCall;
      total.toolResult += current.toolResult;
      total.media += current.media;
    }

    const tokens = total.text + total.reasoning + total.toolCall + total.toolResult + total.media;

    return { ...total, tokens };
  });
};
