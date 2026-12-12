import type {
  ChatCompletionContentPart,
  ChatCompletionRequestMessage,
  ChatCompletionRequestToolCall,
} from "@effect/ai-openai-compat/OpenAiClient";
import { Predicate } from "effect";
import * as Base64 from "effect/encoding/Base64";

import * as Prompt from "#/Prompt.ts";

// Bytes and bare base64 reach the model as a data URI, and a part that already
// states one stands as it is.
const toDataUri = (mediaType: string, data: string | Uint8Array): string =>
  data instanceof Uint8Array
    ? `data:${mediaType};base64,${Base64.encode(data)}`
    : /^data:/i.test(data)
      ? data
      : `data:${mediaType};base64,${data}`;

// An image reaches the model either as inline data or as the URL it lives at.
const toImageUrl = (part: Prompt.FilePart): string => {
  const data = part.data instanceof URL ? part.data.toString() : part.data;

  return Predicate.isString(data) && /^https?:\/\//i.test(data)
    ? data
    : toDataUri(part.mediaType, data);
};

// Chat completions carries a file as inline data, so a file the prompt points a
// URL at has no form here.
const toFileData = (part: Prompt.FilePart): string => {
  const data = part.data instanceof URL ? part.data.toString() : part.data;

  if (Predicate.isString(data) && /^https?:\/\//i.test(data)) {
    throw new Error(`A chat completion cannot read a ${part.mediaType} file from a URL`);
  }

  return toDataUri(part.mediaType, data);
};

const toContentPart = (part: Prompt.UserMessagePart): ChatCompletionContentPart => {
  if (part.type === "text") return { type: "text", text: part.text };

  if (part.mediaType.startsWith("image/")) {
    return { type: "image_url", image_url: { url: toImageUrl(part) } };
  }

  return {
    type: "file",
    file: {
      ...(part.fileName !== undefined ? { filename: part.fileName } : undefined),
      file_data: toFileData(part),
    },
  };
};

const toUserContent = (
  parts: ReadonlyArray<Prompt.UserMessagePart>,
): string | ReadonlyArray<ChatCompletionContentPart> => {
  // A turn of text alone travels as one string, which every provider reads.
  if (parts.every((part) => part.type === "text")) {
    return parts.map((part) => part.text).join("\n");
  }

  return parts.map(toContentPart);
};

export const toMessages = (prompt: Prompt.Prompt): ReadonlyArray<ChatCompletionRequestMessage> => {
  const messages: Array<ChatCompletionRequestMessage> = [];

  for (const message of prompt.content) {
    switch (message.role) {
      case "system": {
        messages.push({ role: "system", content: message.content });
        break;
      }

      case "user": {
        messages.push({ role: "user", content: toUserContent(message.content) });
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
              // A call the provider executed is not replayed as a function call.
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

        // One prompt message stays one chat message, so the reasoning of a turn
        // stays attached to the tool calls it produced.
        if (content !== null || toolCalls.length > 0) {
          messages.push({
            role: "assistant",
            content,
            // DeepSeek, Kimi and GLM read replayed reasoning from this field.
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
};
