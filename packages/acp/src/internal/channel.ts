import {
  ContentBlock,
  type ContentChunk,
  CursorAnchor,
  SessionUpdate,
  type ToolCallContent,
} from "@agentclientprotocol/sdk/experimental/v2/unstable";
import {
  ExtensionKits,
  Prompt,
  Session as CoreSession,
  ToolExtension,
  ToolExtensionKit,
} from "@trajs/core";
import * as StreamingSession from "@trajs/core/StreamingSession";
import type * as StreamingTrajectory from "@trajs/core/StreamingTrajectory";
import { VersionedSchema } from "@trajs/utils";
import { Array as Arr, Channel, Effect, Match, Schema, SchemaIssue } from "effect";
import { Response } from "effect/ai";
import * as Base64 from "effect/encoding/Base64";

import { AcpError } from "#/AcpError.ts";
import type { DecodeChannel, EncodeChannel } from "#/Channel.ts";
import * as Session from "#/Session.ts";

const guards = Object.values(SessionUpdate);

const readUpdate = Schema.decodeUnknownSync(
  Schema.declare<SessionUpdate>((value): value is SessionUpdate =>
    // SAFETY: each SDK guard validates the tag and the corresponding payload.
    guards.some((guard) => guard(value as SessionUpdate)),
  ),
);

type ToolUpdate = Extract<
  SessionUpdate,
  { sessionUpdate: "tool_call_update" | "tool_call_content_chunk" }
>;

const toolUpdate = Schema.StructWithRest(
  Schema.Struct({
    sessionUpdate: Schema.Literals(["tool_call_update", "tool_call_content_chunk"]),
    toolCallId: Schema.String,
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
).pipe(
  Schema.refine((update): update is ToolUpdate => {
    // SAFETY: the SDK guards validate the complete payload for these two tags.
    const value = update as ToolUpdate;

    return SessionUpdate.isToolCallUpdate(value) || SessionUpdate.isToolCallContentChunk(value);
  }),
);

const toolResult = Schema.Struct({
  _version: Schema.tag("2"),
  update: toolUpdate,
  content: Schema.optional(Schema.Array(Schema.Json)),
  rawOutput: Schema.optional(Schema.Json),
}).pipe(VersionedSchema.make);

const tool = ToolExtension.make({
  packageName: "@trajs/acp",
  id: "tool_call",
  parameters: Schema.Struct({
    _version: Schema.tag("2"),
    name: Schema.optional(Schema.String),
    rawInput: Schema.Json,
    update: Schema.optional(toolUpdate),
  }).pipe(VersionedSchema.make),
  success: toolResult,
  failure: toolResult,
});

export const kits = ExtensionKits.make({
  tool: ToolExtensionKit.make(tool),
  event: Session.kit,
  response: Session.responseKit,
});

type Part = StreamingTrajectory.StreamingTrajectoryParts<typeof kits>;

type MessageUpdate = Extract<SessionUpdate, { messageId: string }>;

type Agent = "agent_message" | "agent_thought";

type Message = Agent | "user_message" | "session_message";

type Block =
  | Prompt.TextPart
  | (Prompt.FilePart & { readonly data: Uint8Array })
  | Prompt.ReasoningPart;

const parts = StreamingSession.parts(kits);
const eventExtensions = Object.values(kits.event.exts);

const events = new Map<string, (typeof eventExtensions)[number]>(
  eventExtensions.map((ext) => [ext.tag, ext]),
);

const messageTag = "@trajs/acp/agent_message";
const thoughtTag = "@trajs/acp/agent_thought";
const responseMessage = kits.response.exts[messageTag].response.text;

type ResponseMessage = typeof responseMessage.Type;

const readResponseMessage = Schema.decodeUnknownSync(responseMessage);

const json = Schema.decodeUnknownSync(Schema.Json);

const chunkMetadata = Schema.decodeUnknownSync(
  Schema.Struct({
    content: Schema.Record(Schema.String, Schema.Json),
    _meta: Schema.Record(Schema.String, Schema.Json).pipe(Schema.NullOr, Schema.optional),
  }),
);

const bytes = Schema.decodeUnknownSync(Schema.Uint8ArrayFromBase64);

const file = (data: Uint8Array, mediaType: string) =>
  Object.assign(Prompt.makePart("file", { data, mediaType }), { data });

const textPart = (text: string, thought: boolean) =>
  thought ? Prompt.makePart("reasoning", { text }) : Prompt.makePart("text", { text });

const blockPart = (block: ContentBlock, thought: boolean): Block => {
  if (ContentBlock.isCustom(block)) return textPart(JSON.stringify(block), thought);

  switch (block.type) {
    case "image":
    case "audio":
      return file(bytes(block.data), block.mimeType);
    case "resource":
      return "blob" in block.resource
        ? file(bytes(block.resource.blob), block.resource.mimeType ?? "application/octet-stream")
        : textPart(block.resource.text, thought);
    case "resource_link":
      return textPart(block.uri, thought);
    case "skill":
      return textPart(block.name, thought);
    case "text":
      return textPart(block.text, thought);
  }
};

const extensions = (kind: Agent, data: ResponseMessage) =>
  kind === "agent_message" ? { [messageTag]: data } : { [thoughtTag]: data };

const responsePart = (sessionId: number, kind: Agent, block: Block, data: ResponseMessage) => {
  const response = Match.value(block).pipe(
    Match.discriminatorsExhaustive("type")({
      file: ({ mediaType, data }) => Response.makePart("file", { mediaType, data }),
      text: ({ text }) => Response.makePart("text", { text }),
      reasoning: ({ text }) => Response.makePart("reasoning", { text }),
    }),
  );

  return parts.response({
    sessionId,
    response: Object.assign(response, { extensions: extensions(kind, data) }),
  });
};

const eventPart = (
  sessionId: number,
  update: SessionUpdate,
  patch?: Prompt.Patch,
  message?: Prompt.Message,
): Part => {
  const { sessionUpdate, ...payload } = update;
  const ext = events.get(`@trajs/acp/${sessionUpdate}`);

  if (ext === undefined) throw AcpError.unsupportedUpdate(sessionUpdate);

  const fields = sessionUpdate === "state_update" ? { state: payload } : payload;
  const data = Schema.decodeSync(ext.dataSchema)({ ...fields, _version: "2" });
  const event = ext.event.make({ data, patch, prompt: message && { content: [message] } });

  return { ...CoreSession.EventPartMeta.make({ sessionId, extTag: ext.tag }), event };
};

type Entity = {
  readonly key: string;
  readonly order: number;
  index: number;
  count: number;
  blocks: Array<Block>;
  call?: Call;
};

type Active = {
  readonly entity: Entity;
  readonly kind: Agent;
  readonly messageId: string;
  readonly chunks: Array<Omit<ContentChunk, "messageId">>;
};

type Call = {
  name?: string;
  called: boolean;
  finished: boolean;
  content: Array<ToolCallContent>;
  rawOutput?: Schema.Json;
};

const initialState = () => ({
  entities: new Map<string, Entity>(),
  owners: new Array<Entity>(),
  active: new Map<string, Active>(),
  cursors: new Map<string, { entity: Entity; after: boolean }>(),
});

type State = ReturnType<typeof initialState>;

const entityFor = (state: State, key: string) => {
  const previous = state.entities.get(key);

  if (previous !== undefined) return previous;

  const entity: Entity = {
    key,
    order: state.entities.size,
    index: state.owners.length,
    count: 0,
    blocks: [],
  };

  state.entities.set(key, entity);

  return entity;
};

const append = (state: State, entity: Entity) => {
  if (entity.count === 0) entity.index = state.owners.length;
  state.owners.push(entity);
  entity.count++;
};

const finish = (state: State, sessionId: number, output: Array<Part>) => {
  for (const { entity, kind, messageId, chunks } of state.active.values()) {
    const response =
      kind === "agent_message"
        ? Response.makePart("text-end", { id: messageId })
        : Response.makePart("reasoning-end", { id: messageId });

    const data = responseMessage.make({ messageId, chunks });

    output.push(
      parts.streamingResponseEnd({
        sessionId,
        response: Object.assign(response, { extensions: extensions(kind, data) }),
      }),
    );
    append(state, entity);
  }

  state.active.clear();
};

const promptMessage = (kind: Message, blocks: ReadonlyArray<Block>): Prompt.Message => {
  if (kind === "agent_message" || kind === "agent_thought") {
    return Prompt.makeMessage("assistant", { content: blocks });
  }

  return Prompt.makeMessage("user", {
    content: blocks.filter((block) => block.type !== "reasoning"),
  });
};

const revise = (state: State, entity: Entity, kind: Message): Prompt.Patch => {
  const patch: Array<Prompt.PatchOp> = [];
  const { count, blocks } = entity;
  const size = blocks.length === 0 ? 0 : 1;
  let index = entity.index;

  if (count === 0 && size === 0) return patch;

  if (count === 0) {
    index = state.owners.findIndex((owner) => owner.order > entity.order);

    if (index < 0) index = state.owners.length;
    entity.index = index;
  }

  if (size > 0) {
    const value = promptMessage(kind, blocks);
    const op = count > 0 ? Prompt.PatchOp.cases.replace : Prompt.PatchOp.cases.add;
    patch.push(op.make({ index, value }));
  }

  for (let i = size; i < count; i++) {
    patch.push(Prompt.PatchOp.cases.remove.make({ index: index + size }));
  }

  if (size !== count) {
    state.owners.splice(index, count, ...(size ? [entity] : []));
    entity.count = size;

    for (let i = index + size; i < state.owners.length; i++) {
      const owner = state.owners[i];

      if (owner !== state.owners[i - 1]) owner.index = i;
    }
  }

  return patch;
};

const appendBlock = (entity: Entity, block: Block) => {
  const last = entity.blocks.at(-1);

  if (last?.type === "text" && block.type === "text") {
    entity.blocks[entity.blocks.length - 1] = Prompt.makePart("text", {
      text: last.text + block.text,
    });
  } else if (last?.type === "reasoning" && block.type === "reasoning") {
    entity.blocks[entity.blocks.length - 1] = Prompt.makePart("reasoning", {
      text: last.text + block.text,
    });
  } else {
    entity.blocks.push(block);
  }
};

const writeMessage = (
  state: State,
  sessionId: number,
  output: Array<Part>,
  kind: Message,
  update: MessageUpdate,
) => {
  const { messageId, content } = update;
  const entity = entityFor(state, `${kind}:${messageId}`);
  const agent = kind === "agent_message" || kind === "agent_thought";
  const thought = kind === "agent_thought";
  const fresh = entity.count === 0 && entity.order === state.entities.size - 1;

  let active = state.active.get(entity.key);
  const empty = content === null || (Arr.isArray(content) && content.length === 0);

  if (content === undefined || (entity.count === 0 && !active && empty)) {
    output.push(eventPart(sessionId, update));

    return;
  }

  const chunk = content !== null && !Arr.isArray(content);

  if (
    agent &&
    chunk &&
    (active || fresh) &&
    !ContentBlock.isCustom(content) &&
    content.type === "text"
  ) {
    const { sessionUpdate: _tag, messageId: _, content: _content, ...fields } = update;
    const { type: _type, text, ...properties } = content;

    if (!active) {
      const response = thought
        ? Response.makePart("reasoning-start", { id: messageId })
        : Response.makePart("text-start", { id: messageId });

      output.push(parts.streamingResponse({ sessionId, response }));
      active = { kind, messageId, entity, chunks: [] };
      state.active.set(entity.key, active);
    }

    const metadata =
      update._meta === undefined && content._meta === undefined && content.annotations === undefined
        ? undefined
        : { "@trajs/acp": json(chunkMetadata({ ...fields, content: properties })) };

    const delta = { id: messageId, delta: text, metadata };

    const response = thought
      ? Response.makePart("reasoning-delta", delta)
      : Response.makePart("text-delta", delta);

    output.push(parts.streamingResponse({ sessionId, response }));
    active.chunks.push({ ...fields, content });
    appendBlock(entity, textPart(text, thought));

    return;
  }

  finish(state, sessionId, output);

  if (chunk) {
    appendBlock(entity, blockPart(content, thought));
  } else {
    entity.blocks = (content ?? []).map((block) => blockPart(block, thought));
  }

  if (!fresh || active || entity.blocks.length === 0) {
    const patch = revise(state, entity, kind);
    output.push(eventPart(sessionId, update, patch.length ? patch : undefined));

    return;
  }

  if (!agent) {
    output.push(eventPart(sessionId, update, undefined, promptMessage(kind, entity.blocks)));
    append(state, entity);

    return;
  }

  const { sessionUpdate: _tag, ...payload } = update;
  const data = chunk ? { messageId, chunks: [payload] } : payload;

  for (const block of entity.blocks) {
    const source = entity.count === 0 ? data : { messageId, continuation: true };
    const extension = readResponseMessage({ ...source, _version: "2" });
    output.push(responsePart(sessionId, kind, block, extension));
    append(state, entity);
  }
};

const writeTool = (state: State, sessionId: number, output: Array<Part>, update: ToolUpdate) => {
  const id = update.toolCallId;
  const entity = entityFor(state, `tool_call:${id}`);
  const call: Call = (entity.call ??= { called: false, finished: false, content: [] });

  const common = { id, name: tool.tag, providerExecuted: true };
  let final = false;
  let failed = false;

  if (update.sessionUpdate === "tool_call_content_chunk") {
    call.content.push(update.content);
  } else {
    const { name, rawInput, rawOutput, content, status } = update;

    if (name !== undefined) call.name = name ?? undefined;

    if (content !== undefined) call.content = content?.slice() ?? [];

    if (rawOutput !== undefined) call.rawOutput = json(rawOutput);

    failed = status === "failed" || status === "cancelled";
    final = !call.finished && (failed || status === "completed");

    if (!call.called && rawInput != null) {
      finish(state, sessionId, output);

      const onlyCall =
        !final &&
        status !== "in_progress" &&
        status !== "paused" &&
        rawOutput === undefined &&
        content === undefined;

      const params = tool.parameters.make({
        name: call.name,
        rawInput: json(rawInput),
        update: onlyCall ? update : undefined,
      });

      output.push(
        parts.response({ sessionId, response: Response.toolCallPart({ ...common, params }) }),
      );
      append(state, entity);
      call.called = true;

      if (onlyCall) return;
    }
  }

  const result = final
    ? toolResult.make({
        update,
        content: call.content.map((item) => json(item)),
        rawOutput: call.rawOutput ?? null,
      })
    : toolResult.make({ update });

  if (final) {
    finish(state, sessionId, output);
    append(state, entity);
    call.finished = true;
    call.content = [];
    call.rawOutput = undefined;
  }

  const fields = { ...common, result, encodedResult: result, preliminary: !final };

  const response = failed
    ? Response.toolResultPart({ ...fields, isFailure: true })
    : Response.toolResultPart({ ...fields, isFailure: false });

  output.push(parts.response({ sessionId, response }));
};

const rememberCursor = (state: State, cursorId: string, anchor: CursorAnchor) => {
  if (CursorAnchor.isCustom(anchor) || state.cursors.has(cursorId)) return;

  const id = Match.value(anchor).pipe(
    Match.discriminator("type")("tool_call", (anchor) => anchor.toolCallId),
    Match.discriminator("type")("compaction", (anchor) => anchor.compactionId),
    Match.orElse((anchor) => anchor.messageId),
  );

  const entity = state.entities.get(`${anchor.type}:${id}`);

  if (entity && (anchor.position === "before" || anchor.position === "after")) {
    state.cursors.set(cursorId, { entity, after: anchor.position === "after" });
  }
};

const rewind = (state: State, cursorId: string): Prompt.Patch | undefined => {
  const cursor = state.cursors.get(cursorId);

  if (!cursor) return;

  const limit = cursor.entity.order + Number(cursor.after);
  const patch: Array<Prompt.PatchOp> = [];
  let kept = 0;

  for (const owner of state.owners) {
    if (owner.order >= limit) {
      patch.push(Prompt.PatchOp.cases.remove.make({ index: kept }));
    } else {
      state.owners[kept++] = owner;
    }
  }

  state.owners.length = kept;
  state.cursors.delete(cursorId);

  for (const [id, { entity }] of state.cursors) {
    if (entity.order >= limit) state.cursors.delete(id);
  }

  for (const [key, entity] of state.entities) {
    if (entity.order >= limit) state.entities.delete(key);
  }

  return patch;
};

const write = (state: State, sessionId: number, output: Array<Part>, update: SessionUpdate) => {
  if (SessionUpdate.isCustom(update)) throw AcpError.unsupportedUpdate(update.sessionUpdate);

  switch (update.sessionUpdate) {
    case "agent_message":
    case "agent_message_chunk":
      return writeMessage(state, sessionId, output, "agent_message", update);
    case "agent_thought":
    case "agent_thought_chunk":
      return writeMessage(state, sessionId, output, "agent_thought", update);
    case "user_message":
    case "user_message_chunk":
      return writeMessage(state, sessionId, output, "user_message", update);
    case "session_message":
    case "session_message_chunk":
      return writeMessage(state, sessionId, output, "session_message", update);
    case "tool_call_update":
    case "tool_call_content_chunk":
      return writeTool(state, sessionId, output, update);
    case "cursor_update":
      if (update.anchor) rememberCursor(state, update.cursorId, update.anchor);
      break;
    case "compaction_update":
    case "compaction_summary_chunk":
      entityFor(state, `compaction:${update.compactionId}`);
      break;
    case "session_rewound":
      finish(state, sessionId, output);
      output.push(eventPart(sessionId, update, rewind(state, update.cursorId)));

      return;
    case "state_update":
      if (update.state === "idle") finish(state, sessionId, output);
      break;
    case "replay_complete":
      finish(state, sessionId, output);
      break;
  }

  output.push(eventPart(sessionId, update));
};

const convert = <A>(f: () => A) =>
  Effect.try({
    try: f,
    catch: (error) => {
      if (error instanceof AcpError) return error;

      if (Schema.isSchemaError(error)) return AcpError.invalidPayload(error.issue);

      if (error instanceof Error && SchemaIssue.isIssue(error.cause))
        return AcpError.invalidPayload(error.cause);

      return AcpError.invalidPayload(String(error));
    },
  });

const batch = <A>(output: Array<A>): Array<Arr.NonEmptyReadonlyArray<A>> =>
  Arr.isArrayNonEmpty(output) ? [output] : [];

export const encode = (sessionId: number): EncodeChannel =>
  Channel.identity<Arr.NonEmptyReadonlyArray<SessionUpdate>, AcpError, unknown>().pipe(
    Channel.mapAccum(
      initialState,
      (state, updates) =>
        convert(() => {
          const output: Array<Part> = [];

          for (const update of updates) write(state, sessionId, output, readUpdate(update));

          return [state, batch(output)] as const;
        }),
      {
        onHalt: (state) => {
          const output: Array<Part> = [];
          finish(state, sessionId, output);

          return batch(output);
        },
      },
    ),
  );

const readMessage = (kind: Agent, data: ResponseMessage): Array<SessionUpdate> => {
  const { _version, continuation, chunks, ...message } = data;

  if (continuation) return [];

  if (chunks !== undefined) {
    return chunks.map((chunk) =>
      readUpdate({
        sessionUpdate: `${kind}_chunk`,
        messageId: message.messageId,
        ...chunk,
      }),
    );
  }

  return [readUpdate({ sessionUpdate: kind, ...message })];
};

const readResponse = ({
  uuid,
  response,
}: Extract<Part, { _tag: "Response" }>): Array<SessionUpdate> => {
  switch (response.type) {
    case "text":
    case "reasoning":
    case "file": {
      const message = response.type !== "reasoning" && response.extensions?.[messageTag];
      const thought = response.type !== "text" && response.extensions?.[thoughtTag];

      if (message) return readMessage("agent_message", message);

      if (thought) return readMessage("agent_thought", thought);

      if (response.type !== "file") {
        const content: Array<ContentBlock> = [{ type: "text", text: response.text }];

        return response.type === "text"
          ? [{ sessionUpdate: "agent_message", messageId: uuid, content }]
          : [{ sessionUpdate: "agent_thought", messageId: uuid, content }];
      }

      const { mediaType, data } = response;

      const content: ContentBlock = mediaType.startsWith("image/")
        ? { type: "image", mimeType: mediaType, data: Base64.encode(data) }
        : mediaType.startsWith("audio/")
          ? { type: "audio", mimeType: mediaType, data: Base64.encode(data) }
          : {
              type: "resource",
              resource: { uri: `urn:uuid:${uuid}`, mimeType: mediaType, blob: Base64.encode(data) },
            };

      return [{ sessionUpdate: "agent_message", messageId: uuid, content: [content] }];
    }

    case "tool-call":
      if (response.name !== tool.tag) throw AcpError.unsupportedPart(response.name);

      return response.params.update ? [response.params.update] : [];
    case "tool-result":
      if (response.name !== tool.tag || !("update" in response.result))
        throw AcpError.unsupportedPart(response.name);

      return [response.result.update];
    default:
      throw AcpError.unsupportedPart(response.type);
  }
};

const readPart = (part: Part): Array<SessionUpdate> =>
  Match.value(part).pipe(
    Match.tag("Event", ({ event, extTag }) => {
      const ext = events.get(extTag);

      if (!ext || ext.tag !== event._tag || ext.metadata.packageName !== "@trajs/acp")
        throw AcpError.unsupportedPart(extTag);

      if (!("data" in event)) throw AcpError.invalidPayload(extTag);

      const { _version, ...payload } = Schema.decodeSync(ext.dataSchema)(event.data);

      const fields = "state" in payload && ext === Session.StateUpdate ? payload.state : payload;

      return [readUpdate({ sessionUpdate: ext.metadata.id, ...fields })];
    }),
    Match.tag("Response", readResponse),
    Match.tag("StreamingResponse", ({ response }) => {
      switch (response.type) {
        case "text-start":
        case "reasoning-start":
        case "text-end":
        case "reasoning-end":
          return [];
        case "text-delta":
        case "reasoning-delta": {
          const data = response.metadata["@trajs/acp"];

          const fields = data == null ? { content: {} } : chunkMetadata(data);

          return [
            readUpdate({
              ...fields,
              content: { ...fields.content, type: "text", text: response.delta },
              sessionUpdate:
                response.type === "text-delta" ? "agent_message_chunk" : "agent_thought_chunk",
              messageId: response.id,
            }),
          ];
        }

        default:
          throw AcpError.unsupportedPart(response.type);
      }
    }),
    Match.orElse((part) => {
      throw AcpError.unsupportedPart(part._tag);
    }),
  );

export const decode: DecodeChannel = Channel.identity<
  Arr.NonEmptyReadonlyArray<Part>,
  AcpError,
  unknown
>().pipe(
  Channel.mapEffect((input) => convert(() => input.flatMap(readPart))),
  Channel.filter(Arr.isArrayNonEmpty),
);
