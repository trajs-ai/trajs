import { EventExtension, EventExtensionKit } from "@trajs/core";
import { VersionedSchema } from "@trajs/utils";
import { Schema } from "effect";

const packageName = "@trajs/acp";

const _version = Schema.tag("2");

const Meta = Schema.optional(Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)));

const content = Schema.Union([
  Schema.Struct({
    type: Schema.tag("text"),
    text: Schema.String,
    annotations: Schema.optional(Schema.Unknown),
    _meta: Meta,
  }),
  Schema.Struct({
    type: Schema.tag("image"),
    data: Schema.String,
    mimeType: Schema.String,
    uri: Schema.optional(Schema.NullOr(Schema.String)),
    annotations: Schema.optional(Schema.Unknown),
    _meta: Meta,
  }),
  Schema.Struct({
    type: Schema.tag("audio"),
    data: Schema.String,
    mimeType: Schema.String,
    annotations: Schema.optional(Schema.Unknown),
    _meta: Meta,
  }),
  Schema.Struct({
    type: Schema.tag("resource_link"),
    name: Schema.String,
    uri: Schema.String,
    title: Schema.optional(Schema.NullOr(Schema.String)),
    description: Schema.optional(Schema.NullOr(Schema.String)),
    icons: Schema.optional(Schema.Unknown),
    mimeType: Schema.optional(Schema.NullOr(Schema.String)),
    size: Schema.optional(Schema.NullOr(Schema.Finite)),
    annotations: Schema.optional(Schema.Unknown),
    _meta: Meta,
  }),
  Schema.Struct({
    type: Schema.tag("resource"),
    resource: Schema.Union([
      Schema.Struct({
        text: Schema.String,
        uri: Schema.String,
        mimeType: Schema.optional(Schema.NullOr(Schema.String)),
        _meta: Meta,
      }),
      Schema.Struct({
        blob: Schema.String,
        uri: Schema.String,
        mimeType: Schema.optional(Schema.NullOr(Schema.String)),
        _meta: Meta,
      }),
    ]),
    annotations: Schema.optional(Schema.Unknown),
    _meta: Meta,
  }),
]);

const contentBlock = Schema.suspend(() => content);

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
    background: Schema.optional(Schema.NullOr(Schema.Array(backgroundWork))),
    _meta: Meta,
  }),
  Schema.Struct({
    state: Schema.tag("idle"),
    stopReason: Schema.optional(Schema.NullOr(Schema.String)),
    background: Schema.optional(Schema.NullOr(Schema.Array(backgroundWork))),
    _meta: Meta,
  }),
  Schema.Struct({
    state: Schema.tag("requires_action"),
    background: Schema.optional(Schema.NullOr(Schema.Array(backgroundWork))),
    _meta: Meta,
  }),
  Schema.Struct({
    state: Schema.tag("unknown"),
    background: Schema.optional(Schema.NullOr(Schema.Array(backgroundWork))),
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

export const UserMessage = extension("user_message", "A user message in the session.", {
  messageId: Schema.String,
  content: Schema.optional(Schema.NullOr(Schema.Array(contentBlock))),
  _meta: Meta,
});

export const SessionMessage = extension("session_message", "An inter-session message.", {
  messageId: Schema.String,
  senderSessionId: Schema.optional(Schema.NullOr(Schema.String)),
  recipientSessionId: Schema.optional(Schema.NullOr(Schema.String)),
  senderMessageId: Schema.optional(Schema.NullOr(Schema.String)),
  recipientMessageId: Schema.optional(Schema.NullOr(Schema.String)),
  content: Schema.optional(Schema.NullOr(Schema.Array(contentBlock))),
  _meta: Meta,
});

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
      path: Schema.optional(Schema.NullOr(Schema.String)),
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

export const AvailableCommandsUpdate = extension(
  "available_commands_update",
  "Available commands ready or changed.",
  {
    availableCommands: Schema.Array(
      Schema.Struct({
        name: Schema.String,
        description: Schema.String,
        input: Schema.optional(
          Schema.NullOr(
            Schema.Struct({
              type: Schema.String,
              hint: Schema.optionalKey(Schema.String),
              _meta: Meta,
            }),
          ),
        ),
        _meta: Meta,
      }),
    ),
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
        description: Schema.optional(Schema.NullOr(Schema.String)),
        category: Schema.optional(Schema.NullOr(Schema.String)),
        currentValue: Schema.Union([Schema.String, Schema.Boolean]),
        options: Schema.optional(Schema.Array(Schema.Unknown)),
        _meta: Meta,
      }),
    ),
    _meta: Meta,
  },
);

export const SessionInfoUpdate = extension("session_info_update", "Update to session metadata.", {
  title: Schema.optional(Schema.NullOr(Schema.String)),
  updatedAt: Schema.optional(Schema.NullOr(Schema.String)),
  _meta: Meta,
});

export const Notice = extension("notice", "Fire-and-forget information for the user.", {
  severity: Schema.String,
  title: Schema.String,
  description: Schema.optional(Schema.NullOr(Schema.String)),
  _meta: Meta,
});

export const CompactionUpdate = extension("compaction_update", "Upsert of a context compaction.", {
  compactionId: Schema.String,
  status: Schema.optional(Schema.NullOr(Schema.String)),
  summary: Schema.optional(Schema.NullOr(Schema.Array(contentBlock))),
  error: Schema.optional(Schema.NullOr(Schema.String)),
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

export const SubagentUpdate = extension(
  "subagent_update",
  "Announcement and metadata of a child session.",
  {
    sessionId: Schema.String,
    title: Schema.optional(Schema.NullOr(Schema.String)),
    description: Schema.optional(Schema.NullOr(Schema.String)),
    capabilities: Schema.optional(
      Schema.NullOr(Schema.Struct({ cancel: Schema.optional(Schema.Unknown), _meta: Meta })),
    ),
    state: Schema.optional(Schema.NullOr(state)),
    cwd: Schema.optional(Schema.NullOr(Schema.String)),
    additionalDirectories: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
    _meta: Meta,
  },
);

export const kit = EventExtensionKit.make(
  UserMessage,
  SessionMessage,
  StateUpdate,
  PlanUpdate,
  PlanRemoved,
  AvailableCommandsUpdate,
  ConfigOptionUpdate,
  SessionInfoUpdate,
  Notice,
  CompactionUpdate,
  CompactionSummaryChunk,
  SubagentUpdate,
);
