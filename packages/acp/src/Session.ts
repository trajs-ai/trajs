import type {
  AvailableCommand,
  AvailableCommandInput,
  ContentBlock,
} from "@agentclientprotocol/sdk/experimental/v2/unstable";
import {
  EventExtension,
  EventExtensionKit,
  ResponseExtension,
  ResponseExtensionKit,
} from "@trajs/core";
import { VersionedSchema } from "@trajs/utils";
import { Schema } from "effect";

const packageName = "@trajs/acp" as const;

const _version = Schema.tag("2");

const Meta = Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.NullOr, Schema.optional);

const TextContent = Schema.Struct({
  type: Schema.tag("text"),
  text: Schema.String,
  annotations: Schema.optional(Schema.Unknown),
  _meta: Meta,
});

const ImageContent = Schema.Struct({
  type: Schema.tag("image"),
  data: Schema.String,
  mimeType: Schema.String,
  uri: Schema.String.pipe(Schema.NullOr, Schema.optional),
  annotations: Schema.optional(Schema.Unknown),
  _meta: Meta,
});

const AudioContent = Schema.Struct({
  type: Schema.tag("audio"),
  data: Schema.String,
  mimeType: Schema.String,
  annotations: Schema.optional(Schema.Unknown),
  _meta: Meta,
});

const ResourceLinkContent = Schema.Struct({
  type: Schema.tag("resource_link"),
  name: Schema.String,
  uri: Schema.String,
  title: Schema.String.pipe(Schema.NullOr, Schema.optional),
  description: Schema.String.pipe(Schema.NullOr, Schema.optional),
  icons: Schema.optional(Schema.Unknown),
  mimeType: Schema.String.pipe(Schema.NullOr, Schema.optional),
  size: Schema.Finite.pipe(Schema.NullOr, Schema.optional),
  annotations: Schema.optional(Schema.Unknown),
  _meta: Meta,
});

const TextResourceContent = Schema.Struct({
  text: Schema.String,
  uri: Schema.String,
  mimeType: Schema.String.pipe(Schema.NullOr, Schema.optional),
  _meta: Meta,
});

const BlobResourceContent = Schema.Struct({
  blob: Schema.String,
  uri: Schema.String,
  mimeType: Schema.String.pipe(Schema.NullOr, Schema.optional),
  _meta: Meta,
});

const ResourceContent = Schema.Struct({
  type: Schema.tag("resource"),
  resource: Schema.Union([TextResourceContent, BlobResourceContent]),
  annotations: Schema.optional(Schema.Unknown),
  _meta: Meta,
});

const SkillReference = Schema.Struct({
  type: Schema.tag("skill"),
  name: Schema.String,
  _meta: Meta,
});

const knownContent = Schema.Union([
  TextContent,
  ImageContent,
  AudioContent,
  ResourceLinkContent,
  ResourceContent,
  SkillReference,
]).pipe(Schema.toTaggedUnion("type"));

type UnknownContent = Exclude<ContentBlock, { type: (typeof knownContent.Type)["type"] }>;

const variant = Schema.StructWithRest(Schema.Struct({ type: Schema.String }), [
  Schema.Record(Schema.String, Schema.Unknown),
]);

const UnknownContent = variant.pipe(
  Schema.refine((block): block is UnknownContent => !Object.hasOwn(knownContent.cases, block.type)),
);

const contentBlock = Schema.Union([...knownContent.members, UnknownContent]);

const backgroundWork = Schema.Union([
  Schema.Struct({
    type: Schema.tag("terminal"),
    terminalId: Schema.String,
    _meta: Meta,
  }),
  Schema.Struct({
    type: Schema.tag("tool_call"),
    toolCallId: Schema.String,
    _meta: Meta,
  }),
  Schema.Struct({
    type: Schema.tag("subagent"),
    sessionId: Schema.String,
    _meta: Meta,
  }),
]);

const state = Schema.Union([
  Schema.Struct({
    state: Schema.tag("running"),
    background: Schema.Array(backgroundWork).pipe(Schema.NullOr, Schema.optional),
    _meta: Meta,
  }),
  Schema.Struct({
    state: Schema.tag("idle"),
    stopReason: Schema.String.pipe(Schema.NullOr, Schema.optional),
    error: Schema.Struct({
      code: Schema.Int,
      message: Schema.String,
      data: Schema.optional(Schema.Unknown),
    }).pipe(Schema.NullOr, Schema.optional),
    usage: Schema.Struct({
      totalTokens: Schema.Natural,
      inputTokens: Schema.Natural,
      outputTokens: Schema.Natural,
      thoughtTokens: Schema.Natural.pipe(Schema.NullOr, Schema.optional),
      cachedReadTokens: Schema.Natural.pipe(Schema.NullOr, Schema.optional),
      cachedWriteTokens: Schema.Natural.pipe(Schema.NullOr, Schema.optional),
      _meta: Meta,
    }).pipe(Schema.NullOr, Schema.optional),
    background: Schema.Array(backgroundWork).pipe(Schema.NullOr, Schema.optional),
    _meta: Meta,
  }),
  Schema.Struct({
    state: Schema.tag("requires_action"),
    background: Schema.Array(backgroundWork).pipe(Schema.NullOr, Schema.optional),
    _meta: Meta,
  }),
  Schema.Struct({
    state: Schema.tag("unknown"),
    background: Schema.Array(backgroundWork).pipe(Schema.NullOr, Schema.optional),
    _meta: Meta,
  }),
]);

const extension = <const Id extends string, const Fields extends Schema.Struct.Fields>(
  id: Id,
  description: string,
  fields: Fields,
) =>
  EventExtension.make({
    packageName,
    id,
    description,
    dataSchema: Schema.Struct({ ...fields, _version }).pipe(VersionedSchema.make),
  });

const message = {
  messageId: Schema.String,
  content: Schema.Array(contentBlock).pipe(Schema.NullOr, Schema.optional),
  _meta: Meta,
};

const chunk = {
  content: contentBlock,
  _meta: Meta,
};

const messageChunk = { messageId: Schema.String, ...chunk };

const responseMessage = Schema.Struct({
  ...message,
  chunks: Schema.Struct(chunk).pipe(Schema.Array, Schema.optional),
  continuation: Schema.optional(Schema.Boolean),
  _version,
}).pipe(VersionedSchema.make);

export const responseKit = ResponseExtensionKit.make(
  ResponseExtension.make({
    packageName,
    id: "agent_message",
    response: { text: responseMessage, file: responseMessage },
  }),
  ResponseExtension.make({
    packageName,
    id: "agent_thought",
    response: { reasoning: responseMessage, file: responseMessage },
  }),
);

export const UserMessage = extension("user_message", "A user message in the session.", message);

const AgentMessage = extension("agent_message", "Revision of an agent message.", message);

const AgentMessageChunk = extension(
  "agent_message_chunk",
  "Append to an earlier agent message.",
  messageChunk,
);

const AgentThought = extension("agent_thought", "Revision of an agent thought.", message);

const AgentThoughtChunk = extension(
  "agent_thought_chunk",
  "Append to an earlier agent thought.",
  messageChunk,
);

const UserMessageChunk = extension(
  "user_message_chunk",
  "Content block appended to a user message.",
  messageChunk,
);

export const SessionMessage = extension("session_message", "An inter-session message.", {
  ...message,
  senderSessionId: Schema.String.pipe(Schema.NullOr, Schema.optional),
  recipientSessionId: Schema.String.pipe(Schema.NullOr, Schema.optional),
  senderMessageId: Schema.String.pipe(Schema.NullOr, Schema.optional),
  recipientMessageId: Schema.String.pipe(Schema.NullOr, Schema.optional),
});

const SessionMessageChunk = extension(
  "session_message_chunk",
  "Content block appended to an inter-session message.",
  messageChunk,
);

const PromptSuggestionsUpdate = extension(
  "prompt_suggestions_update",
  "Replacement of the session's prompt suggestions.",
  {
    suggestions: Schema.Array(
      Schema.Struct({
        prompt: Schema.NonEmptyArray(contentBlock),
        _meta: Meta,
      }),
    ),
    _meta: Meta,
  },
);

export const StateUpdate = extension(
  "state_update",
  "Snapshot of the session's foreground activity.",
  {
    state,
  },
);

export const PlanUpdate = extension("plan_update", "Replacement of a plan identified by ID.", {
  plan: Schema.Union([
    Schema.Struct({
      type: Schema.tag("items"),
      planId: Schema.String,
      entries: Schema.Array(
        Schema.Struct({
          content: Schema.String,
          priority: Schema.String,
          status: Schema.String,
          _meta: Meta,
        }),
      ),
      _meta: Meta,
    }),
    Schema.Struct({
      type: Schema.tag("markdown"),
      planId: Schema.String,
      content: Schema.String,
      path: Schema.String.pipe(Schema.NullOr, Schema.optional),
      _meta: Meta,
    }),
  ]),
  _meta: Meta,
});

export const PlanRemoved = extension(
  "plan_removed",
  "Removal notice for a plan identified by ID.",
  {
    planId: Schema.String,
    _meta: Meta,
  },
);

type UnknownCommandInput = Exclude<AvailableCommandInput, { type: "text" }>;

const commandInput = Schema.Union([
  Schema.Struct({
    type: Schema.tag("text"),
    hint: Schema.String,
    _meta: Meta,
  }),
  variant.pipe(Schema.refine((input): input is UnknownCommandInput => input.type !== "text")),
]);

const commandFields = {
  name: Schema.String,
  description: Schema.String,
};

const knownCommand = Schema.Union([
  Schema.Struct({
    type: Schema.tag("command"),
    ...commandFields,
    input: commandInput.pipe(Schema.NullOr, Schema.optional),
    _meta: Meta,
  }),
  Schema.Struct({
    type: Schema.tag("skill"),
    ...commandFields,
    path: Schema.String.pipe(Schema.NullOr, Schema.optional),
    _meta: Meta,
  }),
]).pipe(Schema.toTaggedUnion("type"));

type UnknownCommand = Exclude<AvailableCommand, { type: (typeof knownCommand.Type)["type"] }>;

const UnknownCommand = Schema.StructWithRest(
  Schema.Struct({ type: Schema.String, ...commandFields }),
  [Schema.Record(Schema.String, Schema.Unknown)],
).pipe(
  Schema.refine(
    (command): command is UnknownCommand => !Object.hasOwn(knownCommand.cases, command.type),
  ),
);

export const AvailableCommandsUpdate = extension(
  "available_commands_update",
  "Available commands ready or changed.",
  {
    availableCommands: Schema.Array(Schema.Union([...knownCommand.members, UnknownCommand])),
    _meta: Meta,
  },
);

export const ConfigOptionUpdate = extension(
  "config_option_update",
  "Session configuration options updated.",
  {
    configOptions: Schema.Array(
      Schema.Struct({
        configId: Schema.String,
        type: Schema.String,
        name: Schema.String,
        description: Schema.String.pipe(Schema.NullOr, Schema.optional),
        category: Schema.String.pipe(Schema.NullOr, Schema.optional),
        currentValue: Schema.Union([Schema.String, Schema.Boolean]),
        options: Schema.optional(Schema.Array(Schema.Unknown)),
        _meta: Meta,
      }),
    ),
    _meta: Meta,
  },
);

export const SessionInfoUpdate = extension("session_info_update", "Update to session metadata.", {
  title: Schema.String.pipe(Schema.NullOr, Schema.optional),
  updatedAt: Schema.String.pipe(Schema.NullOr, Schema.optional),
  _meta: Meta,
});

const UsageUpdate = extension("usage_update", "Context window and cost update.", {
  used: Schema.Natural.pipe(Schema.NullOr, Schema.optional),
  size: Schema.Natural.pipe(Schema.NullOr, Schema.optional),
  cost: Schema.Struct({
    amount: Schema.Finite,
    currency: Schema.String,
    _meta: Meta,
  }).pipe(Schema.NullOr, Schema.optional),
  _meta: Meta,
});

const CursorUpdate = extension("cursor_update", "A position in the session history.", {
  cursorId: Schema.String,
  anchor: variant.pipe(Schema.NullOr, Schema.optional),
  capabilities: Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.NullOr, Schema.optional),
  _meta: Meta,
});

export const Notice = extension("notice", "Fire-and-forget information for the user.", {
  severity: Schema.String,
  title: Schema.String,
  description: Schema.String.pipe(Schema.NullOr, Schema.optional),
  _meta: Meta,
});

export const CompactionUpdate = extension("compaction_update", "Upsert of a context compaction.", {
  compactionId: Schema.String,
  status: Schema.String.pipe(Schema.NullOr, Schema.optional),
  summary: Schema.Array(contentBlock).pipe(Schema.NullOr, Schema.optional),
  error: Schema.String.pipe(Schema.NullOr, Schema.optional),
  _meta: Meta,
});

export const CompactionSummaryChunk = extension(
  "compaction_summary_chunk",
  "Content block appended to a compaction's summary.",
  {
    compactionId: Schema.String,
    content: contentBlock,
    _meta: Meta,
  },
);

export const TerminalUpdate = extension(
  "terminal_update",
  "An Agent-owned terminal has been created or updated.",
  {
    terminalId: Schema.String,
    command: Schema.String.pipe(Schema.NullOr, Schema.optional),
    cwd: Schema.String.pipe(Schema.NullOr, Schema.optional),
    output: Schema.Struct({
      data: Schema.String,
      _meta: Meta,
    }).pipe(Schema.NullOr, Schema.optional),
    exitStatus: Schema.Struct({
      exitCode: Schema.Finite.pipe(Schema.NullOr, Schema.optional),
      signal: Schema.String.pipe(Schema.NullOr, Schema.optional),
      _meta: Meta,
    }).pipe(Schema.NullOr, Schema.optional),
    size: Schema.Struct({
      cols: Schema.Finite,
      rows: Schema.Finite,
      _meta: Meta,
    }).pipe(Schema.NullOr, Schema.optional),
    capabilities: Schema.Struct({
      cancel: Schema.optional(Schema.Unknown),
      _meta: Meta,
    }).pipe(Schema.NullOr, Schema.optional),
    _meta: Meta,
  },
);

export const TerminalOutputChunk = extension(
  "terminal_output_chunk",
  "A chunk of bytes appended to an Agent-owned terminal's output.",
  {
    terminalId: Schema.String,
    data: Schema.String,
    _meta: Meta,
  },
);

export const SessionRewound = extension(
  "session_rewound",
  "The Agent rewound the session to a session cursor.",
  {
    cursorId: Schema.String,
    _meta: Meta,
  },
);

export const ReplayComplete = extension(
  "replay_complete",
  "Marks the end of the history replay requested by a session resume.",
  {
    _meta: Meta,
  },
);

export const SubagentUpdate = extension(
  "subagent_update",
  "Announcement and metadata of a child session.",
  {
    sessionId: Schema.String,
    title: Schema.String.pipe(Schema.NullOr, Schema.optional),
    description: Schema.String.pipe(Schema.NullOr, Schema.optional),
    capabilities: Schema.Struct({ cancel: Schema.optional(Schema.Unknown), _meta: Meta }).pipe(
      Schema.NullOr,
      Schema.optional,
    ),
    state: state.pipe(Schema.NullOr, Schema.optional),
    cwd: Schema.String.pipe(Schema.NullOr, Schema.optional),
    additionalDirectories: Schema.Array(Schema.String).pipe(Schema.NullOr, Schema.optional),
    _meta: Meta,
  },
);

export const kit = EventExtensionKit.make(
  UserMessage,
  UserMessageChunk,
  AgentMessage,
  AgentMessageChunk,
  AgentThought,
  AgentThoughtChunk,
  SessionMessage,
  SessionMessageChunk,
  PromptSuggestionsUpdate,
  StateUpdate,
  PlanUpdate,
  PlanRemoved,
  AvailableCommandsUpdate,
  ConfigOptionUpdate,
  SessionInfoUpdate,
  UsageUpdate,
  CursorUpdate,
  Notice,
  CompactionUpdate,
  CompactionSummaryChunk,
  TerminalUpdate,
  TerminalOutputChunk,
  SessionRewound,
  ReplayComplete,
  SubagentUpdate,
);
