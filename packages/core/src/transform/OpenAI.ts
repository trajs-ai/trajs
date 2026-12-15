// `openai` options on a prompt part are declared by this module.
import type {} from "@effect/ai-openai/OpenAiLanguageModel";
import type * as OpenAiSchema from "@effect/ai-openai/OpenAiSchema";
import { Predicate } from "effect";
import * as Base64 from "effect/encoding/Base64";
import type { DeepMutable } from "effect/Types";

import * as Prompt from "#/Prompt.ts";

// An input item keeps the encoded shape the request body takes, which is also
// the shape a part's options hold.
// @effect-diagnostics unstableApiUsage:off
type InputItem = typeof OpenAiSchema.InputItem.Encoded;

type InputContent = typeof OpenAiSchema.InputContent.Encoded;

type ReasoningItem = Extract<InputItem, { type: "reasoning" }>;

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

// A response reads an image, and reads any other file as a PDF.
const toFileContent = (part: Prompt.FilePart, index: number): InputContent => {
  const data = part.data instanceof URL ? part.data.toString() : part.data;

  if (part.mediaType.startsWith("image/")) {
    return { type: "input_image", image_url: toImageUrl(part) };
  }

  if (part.mediaType !== "application/pdf") {
    throw new Error(`A response cannot read a ${part.mediaType} file`);
  }

  // A PDF the prompt points a URL at stays a URL, and inline data needs a name.
  if (Predicate.isString(data) && /^https?:\/\//i.test(data)) {
    return { type: "input_file", file_url: data };
  }

  return {
    type: "input_file",
    filename: part.fileName ?? `part-${index}.pdf`,
    file_data: toDataUri(part.mediaType, data),
  };
};

const toContent = (parts: ReadonlyArray<Prompt.UserMessagePart>): ReadonlyArray<InputContent> =>
  parts.map((part, index) =>
    part.type === "text" ? { type: "input_text", text: part.text } : toFileContent(part, index),
  );

const toToolOutput = (part: Prompt.ToolResultPart): string | ReadonlyArray<InputContent> => {
  if (part.modelOutput === undefined) {
    return Predicate.isString(part.result) ? part.result : JSON.stringify(part.result);
  }

  return part.modelOutput.length === 0 ? "" : toContent(part.modelOutput);
};

export const toInput = (prompt: Prompt.Prompt): ReadonlyArray<InputItem> => {
  const items: Array<InputItem> = [];
  // One reasoning item collects every summary part its turn streamed.
  const reasoningItems = new Map<string, DeepMutable<ReasoningItem>>();
  // An approval travels once, however many results it covers.
  const approvals = new Set<string>();

  for (const message of prompt.content) {
    switch (message.role) {
      case "system": {
        // A reasoning model wants `developer` here, which a prompt does not say.
        items.push({ role: "system", content: [{ type: "input_text", text: message.content }] });
        break;
      }

      case "user": {
        items.push({ role: "user", content: toContent(message.content) });
        break;
      }

      case "assistant": {
        // A turn of text, reasoning and calls is several items here, in the
        // order the parts ran.
        for (const part of message.content) {
          switch (part.type) {
            case "text": {
              const id = part.options.openai?.itemId;

              // An item the provider stored replays by id; text the prompt
              // assembled itself travels as a message item that needs none.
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

              // Reasoning replays as the item the provider stored, so a part
              // that names no item stays out of the input.
              if (Predicate.isNullish(id)) break;

              const item = reasoningItems.get(id);

              if (item === undefined) {
                const created: DeepMutable<ReasoningItem> = {
                  type: "reasoning",
                  id,
                  summary: part.text.length > 0 ? [{ type: "summary_text", text: part.text }] : [],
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
              // A call the provider executed has no function call to replay.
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
            output: toToolOutput(part),
            ...(Predicate.isNotNullish(status) ? { status } : undefined),
          });
        }

        break;
      }
    }
  }

  return items;
};
