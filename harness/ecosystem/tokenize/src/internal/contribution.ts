import type { Prompt } from "@trajs/core";
import { Predicate } from "effect";
import { AiError } from "effect/ai";

type Contribution =
  | { readonly kind: "text" | "reasoning" | "toolCall" | "toolResult"; readonly text: string }
  | { readonly kind: "media"; readonly part: Prompt.FilePart };

const jsonText = <Payload>(payload: Payload): string | undefined =>
  Predicate.isNullish(payload) ? undefined : JSON.stringify(payload);

export const messageContributions = (message: Prompt.Message): ReadonlyArray<Contribution> => {
  if (message.role === "system") return [{ kind: "text", text: message.content }];

  const contributions: Array<Contribution> = [];

  for (const part of message.content) {
    switch (part.type) {
      case "text":
      case "reasoning":
        contributions.push({ kind: part.type, text: part.text });
        break;
      case "tool-call": {
        const params = jsonText(part.params);

        contributions.push({ kind: "toolCall", text: part.name });

        if (params !== undefined) contributions.push({ kind: "toolCall", text: params });

        break;
      }

      case "tool-result": {
        const result = Predicate.isString(part.result) ? part.result : jsonText(part.result);

        contributions.push({ kind: "toolResult", text: part.id });

        if (result !== undefined) contributions.push({ kind: "toolResult", text: result });

        break;
      }

      case "file":
        contributions.push({ kind: "media", part });
        break;
    }
  }

  return contributions;
};

export const tokenizeError = (module: string) => (cause: unknown) =>
  new AiError.AiError({
    module,
    method: "tokenize",
    reason: new AiError.UnknownError({
      description: Predicate.isError(cause) ? cause.message : "Could not tokenize",
    }),
  });
