import type {} from "@effect/ai-openai/OpenAiLanguageModel";
import type * as OpenAiSchema from "@effect/ai-openai/OpenAiSchema";
import { Effect, Predicate } from "effect";
import * as AiError from "effect/ai/AiError";
import * as Base64 from "effect/encoding/Base64";
import type { DeepMutable } from "effect/Types";

import * as Prompt from "#/Prompt.ts";

// @effect-diagnostics unstableApiUsage:off
type InputItem = typeof OpenAiSchema.InputItem.Encoded;

type InputContent = typeof OpenAiSchema.InputContent.Encoded;

type ReasoningItem = Extract<InputItem, { type: "reasoning" }>;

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

const invalidRequest = (description: string) =>
  AiError.make({
    module: "OpenAI",
    method: "toInput",
    reason: new AiError.InvalidRequestError({ description }),
  });

const toFileContent = (
  part: Prompt.FilePart,
  index: number,
): Effect.Effect<InputContent, AiError.AiError> => {
  const data = part.data instanceof URL ? part.data.toString() : part.data;

  if (part.mediaType.startsWith("image/")) {
    return Effect.succeed({ type: "input_image", image_url: toImageUrl(part) });
  }

  if (part.mediaType !== "application/pdf") {
    return Effect.fail(invalidRequest(`A response cannot read a ${part.mediaType} file`));
  }

  if (Predicate.isString(data) && /^https?:\/\//i.test(data)) {
    return Effect.succeed({ type: "input_file", file_url: data });
  }

  return Effect.succeed({
    type: "input_file",
    filename: part.fileName ?? `part-${index}.pdf`,
    file_data: toDataUri(part.mediaType, data),
  });
};

const toContent = (
  parts: ReadonlyArray<Prompt.UserMessagePart>,
): Effect.Effect<ReadonlyArray<InputContent>, AiError.AiError> =>
  Effect.forEach(parts, (part, index): Effect.Effect<InputContent, AiError.AiError> =>
    part.type === "text"
      ? Effect.succeed({ type: "input_text", text: part.text })
      : toFileContent(part, index),
  );

const toToolOutput = (
  part: Prompt.ToolResultPart,
): Effect.Effect<string | ReadonlyArray<InputContent>, AiError.AiError> => {
  if (part.modelOutput === undefined) {
    return Effect.succeed(
      Predicate.isString(part.result) ? part.result : JSON.stringify(part.result),
    );
  }

  return part.modelOutput.length === 0 ? Effect.succeed("") : toContent(part.modelOutput);
};

export const toInput = (
  prompt: Prompt.Prompt,
): Effect.Effect<ReadonlyArray<InputItem>, AiError.AiError> =>
  Effect.gen(function* () {
    const items: Array<InputItem> = [];
    const reasoningItems = new Map<string, DeepMutable<ReasoningItem>>();
    const approvals = new Set<string>();

    for (const message of prompt.content) {
      switch (message.role) {
        case "system": {
          items.push({ role: "system", content: [{ type: "input_text", text: message.content }] });
          break;
        }

        case "user": {
          items.push({ role: "user", content: yield* toContent(message.content) });
          break;
        }

        case "assistant": {
          for (const part of message.content) {
            switch (part.type) {
              case "text": {
                const id = part.options.openai?.itemId;

                if (Predicate.isNullish(id)) {
                  items.push({
                    role: "assistant",
                    content: [{ type: "input_text", text: part.text }],
                  });
                  break;
                }

                items.push({
                  id,
                  type: "message",
                  role: "assistant",
                  status: part.options.openai?.status ?? "completed",
                  content: [
                    {
                      type: "output_text",
                      text: part.text,
                      annotations: part.options.openai?.annotations ?? [],
                    },
                  ],
                });

                break;
              }

              case "reasoning": {
                const id = part.options.openai?.itemId;
                const encrypted = part.options.openai?.encryptedContent ?? null;

                if (Predicate.isNullish(id)) break;

                const item = reasoningItems.get(id);

                if (item === undefined) {
                  const created: DeepMutable<ReasoningItem> = {
                    type: "reasoning",
                    id,
                    summary:
                      part.text.length > 0 ? [{ type: "summary_text", text: part.text }] : [],
                    ...(encrypted !== null ? { encrypted_content: encrypted } : undefined),
                  };

                  reasoningItems.set(id, created);
                  items.push(created);

                  break;
                }

                if (part.text.length > 0)
                  item.summary.push({ type: "summary_text", text: part.text });

                if (encrypted !== null) item.encrypted_content = encrypted;

                break;
              }

              case "tool-call": {
                if (!part.providerExecuted) {
                  const id = part.options.openai?.itemId;
                  const status = part.options.openai?.status;

                  items.push({
                    type: "function_call",
                    call_id: part.id,
                    name: part.name,
                    arguments: JSON.stringify(part.params),
                    ...(Predicate.isNotNullish(id) ? { id } : undefined),
                    ...(Predicate.isNotNullish(status) ? { status } : undefined),
                  });
                }

                break;
              }
            }
          }

          break;
        }

        case "tool": {
          for (const part of message.content) {
            if (part.type === "tool-approval-response") {
              if (approvals.has(part.approvalId)) continue;

              approvals.add(part.approvalId);
              items.push({
                type: "mcp_approval_response",
                approval_request_id: part.approvalId,
                approve: part.approved,
              });

              continue;
            }

            const status = part.options.openai?.status;

            items.push({
              type: "function_call_output",
              call_id: part.id,
              output: yield* toToolOutput(part),
              ...(Predicate.isNotNullish(status) ? { status } : undefined),
            });
          }

          break;
        }
      }
    }

    return items;
  });
