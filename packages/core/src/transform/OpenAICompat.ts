import type {
  ChatCompletionContentPart,
  ChatCompletionRequestMessage,
  ChatCompletionRequestToolCall,
} from "@effect/ai-openai-compat/OpenAiClient";
import { Effect, Predicate } from "effect";
import * as AiError from "effect/ai/AiError";
import * as Base64 from "effect/encoding/Base64";

import * as Prompt from "#/Prompt.ts";

const toDataUri = (mediaType: string, data: string | Uint8Array): string =>
  data instanceof Uint8Array
    ? `data:${mediaType};base64,${Base64.encode(data)}`
    : /^data:/i.test(data)
      ? data
      : `data:${mediaType};base64,${data}`;

const toImageUrl = (part: Prompt.FilePart): string => {
  const data = part.data instanceof URL ? part.data.toString() : part.data;

  return Predicate.isString(data) && /^https?:\/\//i.test(data)
    ? data
    : toDataUri(part.mediaType, data);
};

const invalidInput = (description: string) =>
  AiError.make({
    module: "OpenAICompat",
    method: "toMessages",
    reason: new AiError.InvalidUserInputError({ description }),
  });

const toFileData = (part: Prompt.FilePart): Effect.Effect<string, AiError.AiError> => {
  const data = part.data instanceof URL ? part.data.toString() : part.data;

  if (Predicate.isString(data) && /^https?:\/\//i.test(data)) {
    return Effect.fail(
      invalidInput(`A chat completion cannot read a ${part.mediaType} file from a URL`),
    );
  }

  return Effect.succeed(toDataUri(part.mediaType, data));
};

const toContentPart = (
  part: Prompt.UserMessagePart,
): Effect.Effect<ChatCompletionContentPart, AiError.AiError> => {
  if (part.type === "text") return Effect.succeed({ type: "text", text: part.text });

  if (part.mediaType.startsWith("image/")) {
    return Effect.succeed({ type: "image_url", image_url: { url: toImageUrl(part) } });
  }

  return toFileData(part).pipe(
    Effect.map((file_data) => ({
      type: "file" as const,
      file: {
        ...(part.fileName !== undefined ? { filename: part.fileName } : undefined),
        file_data,
      },
    })),
  );
};

const toUserContent = (
  parts: ReadonlyArray<Prompt.UserMessagePart>,
): Effect.Effect<string | ReadonlyArray<ChatCompletionContentPart>, AiError.AiError> => {
  if (parts.every((part) => part.type === "text")) {
    return Effect.succeed(parts.map((part) => part.text).join("\n"));
  }

  return Effect.forEach(parts, toContentPart);
};

export const toMessages = (
  prompt: Prompt.Prompt,
): Effect.Effect<ReadonlyArray<ChatCompletionRequestMessage>, AiError.AiError> =>
  Effect.gen(function* () {
    const messages: Array<ChatCompletionRequestMessage> = [];

    for (const message of prompt.content) {
      switch (message.role) {
        case "system": {
          messages.push({ role: "system", content: message.content });
          break;
        }

        case "user": {
          messages.push({ role: "user", content: yield* toUserContent(message.content) });
          break;
        }

        case "assistant": {
          let content: string | null = null;
          let reasoning = "";
          const toolCalls: Array<ChatCompletionRequestToolCall> = [];

          for (const part of message.content) {
            switch (part.type) {
              case "text": {
                content = (content ?? "") + part.text;
                break;
              }

              case "reasoning": {
                reasoning += part.text;
                break;
              }

              case "tool-call": {
                if (!part.providerExecuted) {
                  toolCalls.push({
                    id: part.id,
                    type: "function",
                    function: { name: part.name, arguments: JSON.stringify(part.params) },
                  });
                }

                break;
              }
            }
          }

          if (content !== null || toolCalls.length > 0) {
            messages.push({
              role: "assistant",
              content,
              ...(reasoning.length > 0 ? { reasoning_content: reasoning } : undefined),
              ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : undefined),
            });
          }

          break;
        }

        case "tool": {
          for (const part of message.content) {
            if (part.type === "tool-approval-response") continue;

            messages.push({
              role: "tool",
              tool_call_id: part.id,
              content:
                part.modelOutput !== undefined
                  ? Prompt.toolModelOutputToText(part.modelOutput)
                  : Predicate.isString(part.result)
                    ? part.result
                    : JSON.stringify(part.result),
            });
          }

          break;
        }
      }
    }

    return messages;
  });
