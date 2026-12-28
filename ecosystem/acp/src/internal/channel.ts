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

const packageName = "@trajs/acp" as const;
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
  packageName,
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
const events = kits.event.exts;

const isEventTag = (tag: string): tag is keyof typeof events =>
  tag.startsWith(`${packageName}/`) && Object.hasOwn(events, tag);

const messageTag = `${packageName}/agent_message` as const;
const thoughtTag = `${packageName}/agent_thought` as const;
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
  Prompt.makePart(thought ? "reasoning" : "text", { text });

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
  const response =
    block.type === "file"
      ? Response.makePart("file", { mediaType: block.mediaType, data: block.data })
      : Response.makePart(block.type, { text: block.text });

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
  const extTag = `${packageName}/${sessionUpdate}`;

  if (!isEventTag(extTag)) throw AcpError.unsupportedUpdate(sessionUpdate);

  const ext = events[extTag];
  const fields = sessionUpdate === "state_update" ? { state: payload } : payload;
  const data = Schema.decodeSync(ext.dataSchema)({ ...fields, _version: "2" });
  const event = ext.event.make({ data, patch, prompt: message && { content: [message] } });

  return { ...CoreSession.EventPartMeta.make({ sessionId, extTag }), event };
};

type Entity = {
  readonly order: number;
  lastRevision?: number;
  blocks: Array<Block>;
  call?: Call;
};

type Active = {
  readonly kind: Agent;
  readonly messageId: string;
  readonly chunks: Array<Omit<ContentChunk, "messageId">>;
  text: string;
};

type Call = {
  name?: string;
  called: boolean;
  finished: boolean;
  content: Array<ToolCallContent>;
  rawOutput?: Schema.Json;
};

const initialState = (sessionId: number) => ({
  sessionId,
  entities: new Map<string, Entity>(),
  owners: new Array<Entity>(),
  active: new Map<Entity, Active>(),
  cursors: new Map<string, { entity: Entity; after: boolean }>(),
});

type State = ReturnType<typeof initialState>;

const entityFor = (state: State, key: string) => {
  const previous = state.entities.get(key);

  if (previous !== undefined) return previous;

  const entity: Entity = { order: state.entities.size, blocks: [] };

  state.entities.set(key, entity);

  return entity;
};

const finish = (state: State, output: Array<Part>) => {
  for (const [entity, { kind, messageId, chunks, text }] of state.active) {
    const thought = kind === "agent_thought";
    const response = Response.makePart(thought ? "reasoning-end" : "text-end", { id: messageId });
    const data = responseMessage.make({ messageId, chunks });

    output.push(
      parts.streamingResponseEnd({
        sessionId: state.sessionId,
        response: Object.assign(response, { extensions: extensions(kind, data) }),
      }),
    );
    entity.blocks.push(textPart(text, thought));
    state.owners.push(entity);
  }

  state.active.clear();
};

const isAgent = (kind: Message): kind is Agent =>
  kind === "agent_message" || kind === "agent_thought";

const promptMessage = (kind: Message, blocks: ReadonlyArray<Block>): Prompt.Message => {
  if (isAgent(kind)) {
    return Prompt.makeMessage("assistant", { content: blocks });
  }

  return Prompt.makeMessage("user", {
    content: blocks.filter((block) => block.type !== "reasoning"),
  });
};

const revise = ({ owners }: State, entity: Entity, kind: Message): Prompt.Patch => {
  const { add, remove, replace } = Prompt.PatchOp.cases;
  const { blocks, lastRevision } = entity;

  const last =
    lastRevision !== undefined && owners[lastRevision] === entity
      ? lastRevision
      : owners.lastIndexOf(entity);

  if (last < 0) {
    const next = owners.findIndex((owner) => owner.order > entity.order);
    const index = next < 0 ? owners.length : next;
    owners.splice(index, 0, entity);
    entity.lastRevision = index;

    return [add.make({ index, value: promptMessage(kind, blocks) })];
  }

  const patch: Array<Prompt.PatchOp> = [];
  let index = last;

  while (owners[index - 1] === entity) index--;

  if (blocks.length > 0) {
    entity.lastRevision = index;
    patch.push(replace.make({ index, value: promptMessage(kind, blocks) }));
    index++;
  } else {
    entity.lastRevision = undefined;
  }

  if (index <= last) {
    owners.splice(index, last - index + 1);

    for (let i = index; i <= last; i++) patch.push(remove.make({ index }));
  }

  return patch;
};

const appendBlock = (blocks: Array<Block>, block: Block) => {
  const last = blocks.at(-1);

  if (block.type !== "file" && last?.type === block.type) {
    blocks[blocks.length - 1] = Prompt.makePart(block.type, { text: last.text + block.text });
  } else {
    blocks.push(block);
  }
};

const writeMessage = (state: State, output: Array<Part>, kind: Message, update: MessageUpdate) => {
  const { sessionId } = state;
  const { sessionUpdate: _tag, messageId, content, ...fields } = update;
  const entity = entityFor(state, `${kind}:${messageId}`);
  const agent = isAgent(kind);
  const thought = kind === "agent_thought";
  let active = state.active.get(entity);
  const pending = !active && entity.blocks.length === 0;
  const fresh = pending && entity.order === state.entities.size - 1;
  const empty = content === null || (Arr.isArray(content) && content.length === 0);

  if (content === undefined || (pending && empty)) {
    output.push(eventPart(sessionId, update));

    return;
  }

  const chunk = content !== null && !Arr.isArray(content);
  const textChunk = chunk && !ContentBlock.isCustom(content) && content.type === "text";

  if (agent && (active || fresh) && textChunk) {
    if (!active) {
      const response = Response.makePart(thought ? "reasoning-start" : "text-start", {
        id: messageId,
      });

      output.push(parts.streamingResponse({ sessionId, response }));
      active = { kind, messageId, chunks: [], text: "" };
      state.active.set(entity, active);
    }

    let metadata;

    if (
      fields._meta !== undefined ||
      content._meta !== undefined ||
      content.annotations !== undefined
    ) {
      const { type: _type, text: _text, ...properties } = content;
      metadata = { [packageName]: json(chunkMetadata({ ...fields, content: properties })) };
    }

    const response = Response.makePart(thought ? "reasoning-delta" : "text-delta", {
      id: messageId,
      delta: content.text,
      metadata,
    });

    output.push(parts.streamingResponse({ sessionId, response }));
    active.chunks.push({ ...fields, content });
    active.text += content.text;

    return;
  }

  finish(state, output);

  if (chunk) {
    appendBlock(entity.blocks, blockPart(content, thought));
  } else {
    entity.blocks = (content ?? []).map((block) => blockPart(block, thought));
  }

  if (!fresh) {
    output.push(eventPart(sessionId, update, revise(state, entity, kind)));

    return;
  }

  if (!agent) {
    output.push(eventPart(sessionId, update, undefined, promptMessage(kind, entity.blocks)));
    state.owners.push(entity);

    return;
  }

  const data = chunk
    ? { messageId, chunks: [{ ...fields, content }] }
    : { messageId, content, ...fields };

  for (const [index, block] of entity.blocks.entries()) {
    const source = index === 0 ? data : { messageId, continuation: true };
    const extension = readResponseMessage({ ...source, _version: "2" });
    output.push(responsePart(sessionId, kind, block, extension));
    state.owners.push(entity);
  }
};

const writeTool = (state: State, output: Array<Part>, update: ToolUpdate) => {
  const { sessionId } = state;
  const { toolCallId: id } = update;
  const entity = entityFor(state, `tool_call:${id}`);
  const call: Call = (entity.call ??= { called: false, finished: false, content: [] });

  const common = { id, name: tool.tag, providerExecuted: true };
  const chunk = update.sessionUpdate === "tool_call_content_chunk";
  const status = chunk ? undefined : update.status;
  const failed = status === "failed" || status === "cancelled";
  const final = !call.finished && (failed || status === "completed");

  if (chunk) {
    call.content.push(update.content);
  } else {
    const { name, rawInput, rawOutput, content } = update;

    if (name !== undefined) call.name = name ?? undefined;

    if (content !== undefined) call.content = content?.slice() ?? [];

    if (rawOutput !== undefined) call.rawOutput = json(rawOutput);

    const start = !call.called && rawInput != null;

    if (start || final) finish(state, output);

    if (start) {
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
      state.owners.push(entity);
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
    state.owners.push(entity);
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

const write = (state: State, output: Array<Part>, update: SessionUpdate) => {
  const { sessionId } = state;

  if (SessionUpdate.isCustom(update)) throw AcpError.unsupportedUpdate(update.sessionUpdate);

  switch (update.sessionUpdate) {
    case "agent_message":
    case "agent_message_chunk":
      return writeMessage(state, output, "agent_message", update);
    case "agent_thought":
    case "agent_thought_chunk":
      return writeMessage(state, output, "agent_thought", update);
    case "user_message":
    case "user_message_chunk":
      return writeMessage(state, output, "user_message", update);
    case "session_message":
    case "session_message_chunk":
      return writeMessage(state, output, "session_message", update);
    case "tool_call_update":
    case "tool_call_content_chunk":
      return writeTool(state, output, update);
    case "cursor_update":
      if (update.anchor) rememberCursor(state, update.cursorId, update.anchor);
      break;
    case "compaction_update":
    case "compaction_summary_chunk":
      entityFor(state, `compaction:${update.compactionId}`);
      break;
    case "session_rewound":
      finish(state, output);
      output.push(eventPart(sessionId, update, rewind(state, update.cursorId)));

      return;
    case "state_update":
      if (update.state === "idle") finish(state, output);
      break;
    case "replay_complete":
      finish(state, output);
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
      () => initialState(sessionId),
      (state, updates) =>
        convert(() => {
          const output: Array<Part> = [];

          for (const update of updates) write(state, output, readUpdate(update));

          return [state, batch(output)] as const;
        }),
      {
        onHalt: (state) => {
          const output: Array<Part> = [];
          finish(state, output);

          return batch(output);
        },
      },
    ),
  );

const readMessage = (kind: Agent, data: ResponseMessage): Array<SessionUpdate> => {
  const { _version, continuation, chunks, ...message } = data;

  if (continuation) return [];

  if (chunks === undefined) return [readUpdate({ sessionUpdate: kind, ...message })];

  return chunks.map((chunk) =>
    readUpdate({ sessionUpdate: `${kind}_chunk`, messageId: message.messageId, ...chunk }),
  );
};

const fileContent = (
  uuid: string,
  { data, mediaType: mimeType }: Response.FilePart,
): ContentBlock => {
  const encoded = Base64.encode(data);

  if (mimeType.startsWith("image/")) return { type: "image", mimeType, data: encoded };

  if (mimeType.startsWith("audio/")) return { type: "audio", mimeType, data: encoded };

  return { type: "resource", resource: { uri: `urn:uuid:${uuid}`, mimeType, blob: encoded } };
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

      const content: Array<ContentBlock> = [
        response.type === "file"
          ? fileContent(uuid, response)
          : { type: "text", text: response.text },
      ];

      return response.type === "reasoning"
        ? [{ sessionUpdate: "agent_thought", messageId: uuid, content }]
        : [{ sessionUpdate: "agent_message", messageId: uuid, content }];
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
      if (!isEventTag(extTag) || extTag !== event._tag) throw AcpError.unsupportedPart(extTag);

      if (!("data" in event)) throw AcpError.invalidPayload(extTag);

      const ext = events[extTag];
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
          const data = response.metadata[packageName];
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
