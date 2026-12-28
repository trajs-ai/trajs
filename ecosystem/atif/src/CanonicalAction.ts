import { Schema } from "effect";

import {
  ArdUrn,
  Extensions,
  FileScope,
  FinalMetrics,
  JsonObject,
  Modality,
  ModelMetadata,
  Sha256Urn,
  Timestamp,
} from "#/Common.ts";
import { nonNegative, optionalFields, positive, versioned } from "#/internal/schema.ts";

export const CanonicalActionType = Schema.Literals([
  "multi",
  "subagent",
  "message_send",
  "message_read",
  "elicitation",
  "timer",
  "synthetic_context",
  "task_status",
  "task_list",
  "task_stop",
  "shell_command",
  "shell_send_input",
  "script_exec",
  "file_read",
  "file_write",
  "file_search",
  "file_list",
  "file_move",
  "file_delete",
  "search",
  "web_fetch",
  "skill_activate",
  "skill_reference",
  "skill_script",
  "generate_media",
  "mcp_tool",
  "extension",
  "resource_discovery",
]);

export const CanonicalMcpProvenance = versioned({
  server_name: Schema.NonEmptyString,
  server_identifier: Schema.optional(ArdUrn),
  tool_name: Schema.NonEmptyString,
});

export const MessageParticipant = versioned({
  name: Schema.optional(Schema.String),
  trajectory_id: Schema.optional(Schema.String),
  identifier: Schema.optional(ArdUrn),
});

export const CanonicalMultiAction = versioned({
  actions: Schema.Array(Schema.suspend((): Schema.Top => CanonicalAction)),
});

const subagentFields = {
  trajectory_id: Schema.optional(Schema.String),
  uri: Schema.optional(Schema.String),
  agent_name: Schema.optional(Schema.String),
  agent_identifier: Schema.optional(ArdUrn),
  prompt: Schema.optional(Schema.String),
  usage: Schema.optional(FinalMetrics),
};

export const CanonicalSubagent = versioned(subagentFields);

const messageSendFields = {
  sender: Schema.optional(MessageParticipant),
  recipients: Schema.optional(Schema.Array(MessageParticipant)),
  broadcast: Schema.optional(Schema.Boolean),
  task_id: Schema.optional(Schema.String),
  channel_id: Schema.optional(Schema.String),
  thread_id: Schema.optional(Schema.String),
  message_id: Schema.optional(Schema.String),
  message: Schema.optional(Schema.String),
};

export const CanonicalMessageSend = versioned(messageSendFields);

const messageReadFields = {
  channel_id: Schema.optional(Schema.String),
  thread_id: Schema.optional(Schema.String),
  message_ids: Schema.optional(Schema.Array(Schema.String)),
  senders: Schema.optional(Schema.Array(MessageParticipant)),
  wait: Schema.optional(Schema.Boolean),
};

export const CanonicalMessageRead = versioned(messageReadFields);

const elicitationFields = {
  question: Schema.String,
  choices: Schema.optional(Schema.Array(Schema.String)),
  requested_schema: Schema.optional(JsonObject),
};

export const CanonicalElicitation = versioned(elicitationFields);

const timerFields = {
  duration_sec: Schema.optional(nonNegative),
  cron_expression: Schema.optional(Schema.String),
  expire_time: Schema.optional(Timestamp),
  prompt: Schema.optional(Schema.String),
};

export const CanonicalTimer = versioned(timerFields);

const syntheticContextFields = {
  source: Schema.Literals(["system", "environment", "event"]),
};

export const CanonicalSyntheticContext = versioned(syntheticContextFields);

const taskStatusFields = {
  task_id: Schema.NonEmptyString,
  wait: Schema.optional(Schema.Boolean),
  wait_timeout_sec: Schema.optional(nonNegative),
};

export const CanonicalTaskStatus = versioned(taskStatusFields);

const taskListFields = {
  task_type: Schema.optional(Schema.String),
  include_completed: Schema.optional(Schema.Boolean),
};

export const CanonicalTaskList = versioned(taskListFields);

const taskStopFields = {
  task_id: Schema.NonEmptyString,
  signal: Schema.optional(Schema.String),
  reason: Schema.optional(Schema.String),
};

export const CanonicalTaskStop = versioned(taskStopFields);

const shellCommandFields = {
  task_id: Schema.optional(Schema.String),
  cwd: Schema.optional(Schema.String),
  command: Schema.String,
  exit_code: Schema.optional(Schema.Int),
  timeout_sec: Schema.optional(nonNegative),
};

export const CanonicalShellCommand = versioned(shellCommandFields);

const shellSendInputFields = {
  task_id: Schema.NonEmptyString,
  input: Schema.String,
};

export const CanonicalShellSendInput = versioned(shellSendInputFields);

const scriptExecFields = {
  pid: Schema.optional(Schema.String),
  language: Schema.optional(Schema.String),
  path: Schema.optional(Schema.String),
  source: Schema.optional(Schema.String),
  arguments: Schema.optional(Schema.Array(Schema.String)),
  exit_code: Schema.optional(Schema.Int),
};

export const CanonicalScriptExec = versioned(scriptExecFields);

const fileReadFields = {
  scope: Schema.optional(FileScope),
  path: Schema.NonEmptyString,
  line_start: Schema.optional(positive),
  line_end: Schema.optional(positive),
  digest: Schema.optional(Sha256Urn),
};

export const CanonicalFileRead = versioned(fileReadFields);

const fileWriteFields = {
  scope: Schema.optional(FileScope),
  path: Schema.NonEmptyString,
  operation: Schema.optional(Schema.Literals(["create", "edit", "append"])),
  diff: Schema.optional(Schema.String),
  lines_added: Schema.optional(Schema.Natural),
  lines_deleted: Schema.optional(Schema.Natural),
  before_digest: Schema.optional(Sha256Urn),
  after_digest: Schema.optional(Sha256Urn),
};

export const CanonicalFileWrite = versioned(fileWriteFields);

const fileSearchFields = {
  scope: Schema.optional(FileScope),
  query: Schema.String,
  directory: Schema.optional(Schema.String),
  file_extensions: Schema.optional(Schema.Array(Schema.String)),
};

export const CanonicalFileSearch = versioned(fileSearchFields);

const fileListFields = {
  scope: Schema.optional(FileScope),
  directory: Schema.NonEmptyString,
  glob_pattern: Schema.optional(Schema.String),
  recurse: Schema.optional(Schema.Boolean),
};

export const CanonicalFileList = versioned(fileListFields);

const fileMoveFields = {
  scope: Schema.optional(FileScope),
  source: Schema.NonEmptyString,
  destination: Schema.NonEmptyString,
};

export const CanonicalFileMove = versioned(fileMoveFields);

const fileDeleteFields = {
  scope: Schema.optional(FileScope),
  path: Schema.NonEmptyString,
  recurse: Schema.optional(Schema.Boolean),
  before_digest: Schema.optional(Sha256Urn),
};

export const CanonicalFileDelete = versioned(fileDeleteFields);

const searchFields = {
  query: Schema.String,
  source: Schema.optional(Schema.String),
};

export const CanonicalSearch = versioned(searchFields);

const httpStatus = Schema.Int.check(Schema.isBetween({ minimum: 100, maximum: 599 }));

const webFetchFields = {
  method: Schema.optional(Schema.String),
  url: Schema.NonEmptyString,
  headers: Schema.optional(JsonObject),
  request_body: Schema.optional(Schema.String),
  response_status: Schema.optional(httpStatus),
};

export const CanonicalWebFetch = versioned(webFetchFields);

const skillActivateFields = {
  skill_name: Schema.NonEmptyString,
  skill_identifier: Schema.optional(ArdUrn),
  prompt: Schema.optional(Schema.String),
};

export const CanonicalSkillActivate = versioned(skillActivateFields);

const skillReferenceFields = {
  skill_name: Schema.NonEmptyString,
  skill_identifier: Schema.optional(ArdUrn),
  path: Schema.NonEmptyString,
};

export const CanonicalSkillReference = versioned(skillReferenceFields);

const skillScriptFields = {
  skill_name: Schema.NonEmptyString,
  skill_identifier: Schema.optional(ArdUrn),
  script_name: Schema.NonEmptyString,
  arguments: Schema.optional(Schema.Array(Schema.String)),
  cwd: Schema.optional(Schema.String),
};

export const CanonicalSkillScript = versioned(skillScriptFields);

const generateMediaFields = {
  modality: Modality,
  prompt: Schema.String,
  model: Schema.optional(ModelMetadata),
  candidate_count: Schema.optional(positive),
};

export const CanonicalGenerateMedia = versioned(generateMediaFields);

const extensionFields = {
  namespace: Schema.NonEmptyString,
  data: Schema.optional(JsonObject),
};

export const CanonicalExtension = versioned(extensionFields);

const resourceDiscoveryFields = {
  query: Schema.String,
  types: Schema.optional(Schema.Array(Schema.String)),
};

export const CanonicalResourceDiscovery = versioned(resourceDiscoveryFields);

const envelope = {
  reason: Schema.optional(Schema.String),
  mcp: Schema.optional(CanonicalMcpProvenance),
  extensions: Schema.optional(Extensions),
};

export const CanonicalAction = Schema.Union([
  versioned({
    type: Schema.tag("multi"),
    multi: Schema.suspend((): Schema.Top => CanonicalMultiAction),
    ...envelope,
  }),
  versioned({ type: Schema.tag("subagent"), subagent: CanonicalSubagent, ...envelope }),
  versioned({ type: Schema.tag("message_send"), message_send: CanonicalMessageSend, ...envelope }),
  versioned({ type: Schema.tag("message_read"), message_read: CanonicalMessageRead, ...envelope }),
  versioned({ type: Schema.tag("elicitation"), elicitation: CanonicalElicitation, ...envelope }),
  versioned({ type: Schema.tag("timer"), timer: CanonicalTimer, ...envelope }),
  versioned({
    type: Schema.tag("synthetic_context"),
    synthetic_context: CanonicalSyntheticContext,
    ...envelope,
  }),
  versioned({ type: Schema.tag("task_status"), task_status: CanonicalTaskStatus, ...envelope }),
  versioned({ type: Schema.tag("task_list"), task_list: CanonicalTaskList, ...envelope }),
  versioned({ type: Schema.tag("task_stop"), task_stop: CanonicalTaskStop, ...envelope }),
  versioned({
    type: Schema.tag("shell_command"),
    shell_command: CanonicalShellCommand,
    ...envelope,
  }),
  versioned({
    type: Schema.tag("shell_send_input"),
    shell_send_input: CanonicalShellSendInput,
    ...envelope,
  }),
  versioned({ type: Schema.tag("script_exec"), script_exec: CanonicalScriptExec, ...envelope }),
  versioned({ type: Schema.tag("file_read"), file_read: CanonicalFileRead, ...envelope }),
  versioned({ type: Schema.tag("file_write"), file_write: CanonicalFileWrite, ...envelope }),
  versioned({ type: Schema.tag("file_search"), file_search: CanonicalFileSearch, ...envelope }),
  versioned({ type: Schema.tag("file_list"), file_list: CanonicalFileList, ...envelope }),
  versioned({ type: Schema.tag("file_move"), file_move: CanonicalFileMove, ...envelope }),
  versioned({ type: Schema.tag("file_delete"), file_delete: CanonicalFileDelete, ...envelope }),
  versioned({ type: Schema.tag("search"), search: CanonicalSearch, ...envelope }),
  versioned({ type: Schema.tag("web_fetch"), web_fetch: CanonicalWebFetch, ...envelope }),
  versioned({
    type: Schema.tag("skill_activate"),
    skill_activate: CanonicalSkillActivate,
    ...envelope,
  }),
  versioned({
    type: Schema.tag("skill_reference"),
    skill_reference: CanonicalSkillReference,
    ...envelope,
  }),
  versioned({ type: Schema.tag("skill_script"), skill_script: CanonicalSkillScript, ...envelope }),
  versioned({
    type: Schema.tag("generate_media"),
    generate_media: CanonicalGenerateMedia,
    ...envelope,
  }),
  versioned({ type: Schema.tag("extension"), extension: CanonicalExtension, ...envelope }),
  versioned({
    type: Schema.tag("resource_discovery"),
    resource_discovery: CanonicalResourceDiscovery,
    ...envelope,
  }),
  versioned({ ...envelope, type: Schema.tag("mcp_tool"), mcp: CanonicalMcpProvenance }),
]);

const actionsEvent = Schema.Array(Schema.suspend((): Schema.Top => CanonicalActionEvent));

const multiEvent = Schema.suspend(() =>
  versioned({
    actions: Schema.optional(actionsEvent),
  }),
);

export const CanonicalActionEvent = Schema.Union([
  versioned({
    type: Schema.optional(Schema.tag("multi")),
    multi: Schema.suspend((): Schema.Top => multiEvent),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("subagent")),
    subagent: versioned(optionalFields(subagentFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("message_send")),
    message_send: versioned(optionalFields(messageSendFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("message_read")),
    message_read: versioned(optionalFields(messageReadFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("elicitation")),
    elicitation: versioned(optionalFields(elicitationFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("timer")),
    timer: versioned(optionalFields(timerFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("synthetic_context")),
    synthetic_context: versioned(optionalFields(syntheticContextFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("task_status")),
    task_status: versioned(optionalFields(taskStatusFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("task_list")),
    task_list: versioned(optionalFields(taskListFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("task_stop")),
    task_stop: versioned(optionalFields(taskStopFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("shell_command")),
    shell_command: versioned(optionalFields(shellCommandFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("shell_send_input")),
    shell_send_input: versioned(optionalFields(shellSendInputFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("script_exec")),
    script_exec: versioned(optionalFields(scriptExecFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("file_read")),
    file_read: versioned(optionalFields(fileReadFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("file_write")),
    file_write: versioned(optionalFields(fileWriteFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("file_search")),
    file_search: versioned(optionalFields(fileSearchFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("file_list")),
    file_list: versioned(optionalFields(fileListFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("file_move")),
    file_move: versioned(optionalFields(fileMoveFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("file_delete")),
    file_delete: versioned(optionalFields(fileDeleteFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("search")),
    search: versioned(optionalFields(searchFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("web_fetch")),
    web_fetch: versioned(optionalFields(webFetchFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("skill_activate")),
    skill_activate: versioned(optionalFields(skillActivateFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("skill_reference")),
    skill_reference: versioned(optionalFields(skillReferenceFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("skill_script")),
    skill_script: versioned(optionalFields(skillScriptFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("generate_media")),
    generate_media: versioned(optionalFields(generateMediaFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("extension")),
    extension: versioned(optionalFields(extensionFields)),
    ...envelope,
  }),
  versioned({
    type: Schema.optional(Schema.tag("resource_discovery")),
    resource_discovery: versioned(optionalFields(resourceDiscoveryFields)),
    ...envelope,
  }),
  versioned({
    ...envelope,
    type: Schema.optional(Schema.tag("mcp_tool")),
    mcp: CanonicalMcpProvenance,
  }),
]);
