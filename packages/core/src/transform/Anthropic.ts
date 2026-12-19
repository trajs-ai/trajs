import type {} from "@effect/ai-anthropic/AnthropicLanguageModel";
import type * as Generated from "@effect/ai-anthropic/Generated";
import { Effect, Predicate } from "effect";
import * as AiError from "effect/ai/AiError";
import * as Base64 from "effect/encoding/Base64";

import * as Prompt from "#/Prompt.ts";

type TextBlock = typeof Generated.BetaRequestTextBlock.Encoded;

type ImageBlock = typeof Generated.BetaRequestImageBlock.Encoded;

type DocumentBlock = typeof Generated.BetaRequestDocumentBlock.Encoded;

type ContentBlock = typeof Generated.BetaInputContentBlock.Encoded;

type InputMessage = typeof Generated.BetaInputMessage.Encoded;

type ToolUseInput = (typeof Generated.BetaRequestToolUseBlock.Encoded)["input"];

type ContentGroup = SystemGroup | AssistantGroup | UserGroup;

interface SystemGroup {
  readonly type: "system";
  readonly messages: Array<Prompt.SystemMessage>;
}

interface AssistantGroup {
  readonly type: "assistant";
  readonly messages: Array<Prompt.AssistantMessage>;
}

interface UserGroup {
  readonly type: "user";
  readonly messages: Array<Prompt.ToolMessage | Prompt.UserMessage>;
}

const groupMessages = (prompt: Prompt.Prompt): ReadonlyArray<ContentGroup> => {
  const groups: Array<ContentGroup> = [];
  let current: ContentGroup | undefined = undefined;

  for (const message of prompt.content) {
    switch (message.role) {
      case "system": {
        if (current?.type !== "system") {
          current = { type: "system", messages: [] };
          groups.push(current);
        }

        current.messages.push(message);
        break;
      }

      case "assistant": {
        if (current?.type !== "assistant") {
          current = { type: "assistant", messages: [] };
          groups.push(current);
        }

        current.messages.push(message);
        break;
      }

      case "tool":
      case "user": {
        if (current?.type !== "user") {
          current = { type: "user", messages: [] };
          groups.push(current);
        }

        current.messages.push(message);
        break;
      }
    }
  }

  return groups;
};

const toBase64 = (data: string | Uint8Array): string =>
  Predicate.isString(data) ? data.replace(/^data:[^;]+;base64,/, "") : Base64.encode(data);

const toUrl = (data: string | Uint8Array): string | undefined =>
  Predicate.isString(data) && /^https?:\/\//i.test(data) ? data : undefined;

const toImageMediaType = (
  mediaType: string,
): "image/jpeg" | "image/png" | "image/gif" | "image/webp" | undefined => {
  switch (mediaType) {
    case "image/*":
      return "image/jpeg";

    case "image/jpeg":
    case "image/png":
    case "image/gif":
    case "image/webp":
      return mediaType;

    default:
      return undefined;
  }
};

const invalidInput = (description: string) =>
  AiError.make({
    module: "Anthropic",
    method: "toMessages",
    reason: new AiError.InvalidUserInputError({ description }),
  });

const toFileBlock = (
  part: Prompt.FilePart,
): Effect.Effect<ImageBlock | DocumentBlock, AiError.AiError> => {
  const data = part.data instanceof URL ? part.data.toString() : part.data;
  const url = toUrl(data);

  if (part.mediaType.startsWith("image/")) {
    const mediaType = toImageMediaType(part.mediaType);

    if (mediaType === undefined) {
      return Effect.fail(invalidInput(`Anthropic cannot read a ${part.mediaType} image`));
    }

    return Effect.succeed({
      type: "image",
      source:
        url !== undefined
          ? { type: "url", url }
          : { type: "base64", media_type: mediaType, data: toBase64(data) },
    });
  }

  if (part.mediaType !== "application/pdf") {
    return Effect.fail(invalidInput(`Anthropic cannot read a ${part.mediaType} file`));
  }

  return Effect.succeed({
    type: "document",
    source:
      url !== undefined
        ? { type: "url", url }
        : { type: "base64", media_type: "application/pdf", data: toBase64(data) },
    title: part.fileName ?? null,
  });
};

const toToolResultPart = (
  part: Prompt.ToolModelOutputPart,
): Effect.Effect<TextBlock | ImageBlock | DocumentBlock, AiError.AiError> =>
  part.type === "text" ? Effect.succeed({ type: "text", text: part.text }) : toFileBlock(part);

const toToolResultContent = (
  parts: ReadonlyArray<Prompt.ToolModelOutputPart>,
): Effect.Effect<string | ReadonlyArray<TextBlock | ImageBlock | DocumentBlock>, AiError.AiError> =>
  parts.length === 0 ? Effect.succeed("") : Effect.forEach(parts, toToolResultPart);

interface MessagesRequest {
  readonly system: ReadonlyArray<TextBlock> | undefined;
  readonly messages: ReadonlyArray<InputMessage>;
}

export const toMessages = (
  prompt: Prompt.Prompt,
): Effect.Effect<MessagesRequest, AiError.AiError> =>
  Effect.gen(function* () {
    const groups = groupMessages(prompt);
    const system: Array<TextBlock> = [];
    const messages: Array<InputMessage> = [];

    for (let index = 0; index < groups.length; index++) {
      const group = groups[index]!;
      const isLastGroup = index === groups.length - 1;

      switch (group.type) {
        case "system": {
          for (const message of group.messages) {
            system.push({ type: "text", text: message.content });
          }

          break;
        }

        case "user": {
          const content: Array<ContentBlock> = [];

          for (const message of group.messages) {
            switch (message.role) {
              case "user": {
                for (const part of message.content) {
                  if (part.type === "text") {
                    content.push({ type: "text", text: part.text });
                  } else {
                    content.push(yield* toFileBlock(part));
                  }
                }

                break;
              }

              case "tool": {
                for (const part of message.content) {
                  if (part.type === "tool-approval-response") continue;

                  const output =
                    part.modelOutput !== undefined
                      ? yield* toToolResultContent(part.modelOutput)
                      : Predicate.isString(part.result)
                        ? part.result
                        : JSON.stringify(part.result);

                  content.push({
                    type: "tool_result",
                    tool_use_id: part.id,
                    content: output,
                    is_error: part.isFailure,
                  });
                }

                break;
              }
            }
          }

          messages.push({ role: "user", content });
          break;
        }

        case "assistant": {
          const content: Array<ContentBlock> = [];

          for (let messageIndex = 0; messageIndex < group.messages.length; messageIndex++) {
            const message = group.messages[messageIndex]!;
            const isLastMessage = isLastGroup && messageIndex === group.messages.length - 1;

            for (let partIndex = 0; partIndex < message.content.length; partIndex++) {
              const part = message.content[partIndex]!;

              switch (part.type) {
                case "text": {
                  content.push({
                    type: "text",
                    text:
                      isLastMessage && partIndex === message.content.length - 1
                        ? part.text.trim()
                        : part.text,
                  });

                  break;
                }

                case "reasoning": {
                  const info = part.options.anthropic?.info;

                  if (info === null || info === undefined) break;

                  content.push(
                    info.type === "thinking"
                      ? { type: "thinking", thinking: part.text, signature: info.signature }
                      : { type: "redacted_thinking", data: info.redactedData },
                  );

                  break;
                }

                case "tool-call": {
                  if (part.providerExecuted) break;

                  content.push({
                    type: "tool_use",
                    id: part.id,
                    name: part.name,
                    // SAFETY: a recorded call holds the JSON the model produced.
                    input: part.params as ToolUseInput,
                  });

                  break;
                }
              }
            }
          }

          messages.push({ role: "assistant", content });
          break;
        }
      }
    }

    return { system: system.length > 0 ? system : undefined, messages };
  });
