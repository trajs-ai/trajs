import { VersionedSchema } from "@trajs/utils";
import { Schema } from "effect";

import { nonNegative, positive, struct, versioned } from "#/internal/schema.ts";

export const Timestamp = Schema.DateTimeUtcFromString;

export const Sha256Urn = Schema.String.check(Schema.isPattern(/^urn:sha256:[0-9a-f]{64}$/u));

export const ArdUrn = Schema.NonEmptyString;

export const Modality = Schema.NonEmptyString;

export const JsonObject = Schema.Record(Schema.String, Schema.Unknown);

export const Extensions = Schema.Record(
  Schema.NonEmptyString,
  Schema.Record(Schema.String, Schema.Unknown),
);

export const DocumentType = Schema.Literals(["events", "trajectories"]);

export const AtifRecordType = Schema.Literals([
  "meta",
  "event",
  "session",
  "trajectory",
  "step",
  "extension",
]);

export const TrajectoryLineageReason = Schema.NonEmptyString;

export const TrajectoryStatus = Schema.NonEmptyString;

export const StepSource = Schema.Literals(["system", "user", "agent"]);

export const StopReason = Schema.NonEmptyString;

export const ActionExecutor = Schema.Literals(["client", "environment", "provider", "external"]);

export const ActionType = Schema.NonEmptyString;

export const CostSource = Schema.NonEmptyString;

export const OutputContentPartType = Schema.Literals([
  "text",
  "reasoning",
  "data",
  "image",
  "audio",
  "video",
  "document",
]);

export const ContentPartType = Schema.Literals([
  "text",
  "reasoning",
  "data",
  "image",
  "audio",
  "video",
  "document",
  "action",
]);

export const TruncationStrategy = Schema.Literals(["head", "tail", "head_tail"]);

export const RedactionStrategy = Schema.NonEmptyString;

export const RedactionReason = Schema.NonEmptyString;

export const FileScope = Schema.Literals([
  "workspace",
  "computer",
  "memory",
  "session",
  "scratch",
  "artifact",
]);

export const Principal = versioned({
  identifier: Schema.optional(Schema.NonEmptyString),
  extensions: Schema.optional(Extensions),
});

export const ErrorInfo = versioned({
  code: Schema.optional(Schema.String),
  message: Schema.optional(Schema.String),
  extensions: Schema.optional(Extensions),
});

const blob = {
  digest: Schema.optional(Sha256Urn),
  uri: Schema.optional(Schema.NonEmptyString),
  media_type: Schema.NonEmptyString,
  size_bytes: Schema.optional(Schema.Natural),
  filename: Schema.optional(Schema.String),
};

const resolvable = (value: { readonly digest?: string; readonly uri?: string }) =>
  value.digest !== undefined || value.uri !== undefined ? undefined : "Expected digest or uri";

export const BlobReference = struct(blob)
  .check(Schema.makeFilter(resolvable))
  .pipe(VersionedSchema.make);

export const MediaSource = struct({
  ...blob,
  duration_sec: Schema.optional(nonNegative),
})
  .check(Schema.makeFilter(resolvable))
  .pipe(VersionedSchema.make);

export const ReasoningContent = versioned({
  text: Schema.optional(Schema.String),
  summarized: Schema.optional(Schema.Boolean),
  signature: Schema.optional(Schema.String),
});

export const Citation = versioned({
  uri: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
  cited_text: Schema.optional(Schema.String),
  extensions: Schema.optional(Extensions),
});

export const RedactionInfo = versioned({
  strategy: Schema.optional(RedactionStrategy),
  reason: Schema.optional(RedactionReason),
  code: Schema.optional(Schema.String),
  count: Schema.optional(positive),
  extensions: Schema.optional(Extensions),
});

export const TruncationInfo = versioned({
  original_bytes: Schema.optional(Schema.Natural),
  strategy: Schema.optional(TruncationStrategy),
  blob: Schema.optional(BlobReference),
  extensions: Schema.optional(Extensions),
});

export const FieldModification = struct({
  truncation: Schema.optional(TruncationInfo),
  redactions: Schema.optional(Schema.NonEmptyArray(RedactionInfo)),
  extensions: Schema.optional(Extensions),
})
  .check(
    Schema.makeFilter((value) =>
      value.truncation !== undefined ||
      value.redactions !== undefined ||
      value.extensions !== undefined
        ? undefined
        : "Expected truncation, redactions, or extensions",
    ),
  )
  .pipe(VersionedSchema.make);

export const ModifiedFieldsMap = Schema.Record(Schema.NonEmptyString, FieldModification);

const part = <const Fields extends Schema.Struct.Fields, const Type extends string>(
  type: Type,
  fields: Fields,
) => versioned({ type: Schema.tag(type), ...fields });

const TextPart = part("text", { text: Schema.String });

const ReasoningPart = part("reasoning", { reasoning: ReasoningContent });

const DataPart = part("data", { data: JsonObject });

const MediaPart = versioned({
  type: Schema.Literals(["image", "audio", "video", "document"]),
  source: MediaSource,
});

const ActionPart = part("action", { action_id: Schema.NonEmptyString });

export const OutputContentPart = Schema.Union([TextPart, ReasoningPart, DataPart, MediaPart]);

export const ContentPart = Schema.Union([TextPart, ReasoningPart, DataPart, MediaPart, ActionPart]);

const eventPart = <const Fields extends Schema.Struct.Fields, const Type extends string>(
  type: Type,
  fields: Fields,
) => versioned({ type: Schema.optional(Schema.tag(type)), ...fields });

const TextPartEvent = eventPart("text", { text: Schema.String });

const ReasoningPartEvent = eventPart("reasoning", { reasoning: ReasoningContent });

const DataPartEvent = eventPart("data", { data: JsonObject });

const MediaPartEvent = versioned({
  type: Schema.optional(Schema.Literals(["image", "audio", "video", "document"])),
  source: MediaSource,
});

const ActionPartEvent = eventPart("action", { action_id: Schema.NonEmptyString });

export const OutputContentPartEvent = Schema.Union([
  TextPartEvent,
  ReasoningPartEvent,
  DataPartEvent,
  MediaPartEvent,
]);

export const ContentPartEvent = Schema.Union([
  TextPartEvent,
  ReasoningPartEvent,
  DataPartEvent,
  MediaPartEvent,
  ActionPartEvent,
]);

type Usage = {
  readonly input_tokens?: number;
  readonly output_tokens?: number;
  readonly cache_read_tokens?: number;
  readonly cache_write_tokens?: number;
  readonly reasoning_tokens?: number;
};

const inclusive = (value: Usage) => {
  if (value.cache_read_tokens !== undefined && value.input_tokens === undefined)
    return "Expected input_tokens alongside cache_read_tokens";

  if (value.cache_write_tokens !== undefined && value.input_tokens === undefined)
    return "Expected input_tokens alongside cache_write_tokens";

  if (value.reasoning_tokens !== undefined && value.output_tokens === undefined)
    return "Expected output_tokens alongside reasoning_tokens";

  if (
    value.input_tokens !== undefined &&
    value.input_tokens < (value.cache_read_tokens ?? 0) + (value.cache_write_tokens ?? 0)
  )
    return "Expected input_tokens to include cached tokens";

  if (value.output_tokens !== undefined && value.output_tokens < (value.reasoning_tokens ?? 0))
    return "Expected output_tokens to include reasoning_tokens";

  return undefined;
};

export const GranularTokenUsage = struct({
  model_name: Schema.optional(Schema.String),
  modality: Schema.optional(Modality),
  input_tokens: Schema.optional(Schema.Natural),
  output_tokens: Schema.optional(Schema.Natural),
  cache_read_tokens: Schema.optional(Schema.Natural),
  cache_write_tokens: Schema.optional(Schema.Natural),
  reasoning_tokens: Schema.optional(Schema.Natural),
  cost_usd: Schema.optional(nonNegative),
})
  .check(Schema.makeFilter(inclusive))
  .pipe(VersionedSchema.make);

type Totals = {
  readonly total_input_tokens?: number;
  readonly total_output_tokens?: number;
  readonly total_cache_read_tokens?: number;
  readonly total_cache_write_tokens?: number;
  readonly total_reasoning_tokens?: number;
};

const inclusiveTotals = (value: Totals) => {
  if (value.total_cache_read_tokens !== undefined && value.total_input_tokens === undefined)
    return "Expected total_input_tokens alongside total_cache_read_tokens";

  if (value.total_cache_write_tokens !== undefined && value.total_input_tokens === undefined)
    return "Expected total_input_tokens alongside total_cache_write_tokens";

  if (value.total_reasoning_tokens !== undefined && value.total_output_tokens === undefined)
    return "Expected total_output_tokens alongside total_reasoning_tokens";

  if (
    value.total_input_tokens !== undefined &&
    value.total_input_tokens <
      (value.total_cache_read_tokens ?? 0) + (value.total_cache_write_tokens ?? 0)
  )
    return "Expected total_input_tokens to include cached tokens";

  if (
    value.total_output_tokens !== undefined &&
    value.total_output_tokens < (value.total_reasoning_tokens ?? 0)
  )
    return "Expected total_output_tokens to include reasoning_tokens";

  return undefined;
};

export const StepMetrics = struct({
  input_tokens: Schema.optional(Schema.Natural),
  output_tokens: Schema.optional(Schema.Natural),
  cache_read_tokens: Schema.optional(Schema.Natural),
  cache_write_tokens: Schema.optional(Schema.Natural),
  reasoning_tokens: Schema.optional(Schema.Natural),
  cost_usd: Schema.optional(nonNegative),
  cost_source: Schema.optional(CostSource),
  retry_count: Schema.optional(Schema.Natural),
  time_to_first_token_ms: Schema.optional(nonNegative),
  duration_ms: Schema.optional(nonNegative),
  response_id: Schema.optional(Schema.String),
  prompt_token_ids: Schema.optional(Schema.Array(Schema.Int)),
  completion_token_ids: Schema.optional(Schema.Array(Schema.Int)),
  logprobs: Schema.optional(Schema.Array(Schema.Finite)),
  granular: Schema.optional(Schema.Array(GranularTokenUsage)),
  extensions: Schema.optional(Extensions),
})
  .check(Schema.makeFilter(inclusive))
  .pipe(VersionedSchema.make);

export const FinalMetrics = struct({
  total_input_tokens: Schema.optional(Schema.Natural),
  total_output_tokens: Schema.optional(Schema.Natural),
  total_cache_read_tokens: Schema.optional(Schema.Natural),
  total_cache_write_tokens: Schema.optional(Schema.Natural),
  total_reasoning_tokens: Schema.optional(Schema.Natural),
  total_cost_usd: Schema.optional(nonNegative),
  cost_source: Schema.optional(CostSource),
  total_steps: Schema.optional(Schema.Natural),
  total_llm_calls: Schema.optional(Schema.Natural),
  total_duration_ms: Schema.optional(nonNegative),
  granular: Schema.optional(Schema.Array(GranularTokenUsage)),
  extensions: Schema.optional(Extensions),
})
  .check(Schema.makeFilter(inclusiveTotals))
  .pipe(VersionedSchema.make);

export const CompactionInfo = versioned({
  trigger: Schema.optional(Schema.NonEmptyString),
  boundary: Schema.optional(Schema.NonEmptyString),
  event_id_start: Schema.optional(Schema.String),
  event_id_end: Schema.optional(Schema.String),
  step_id_start: Schema.optional(positive),
  step_id_end: Schema.optional(positive),
  summary: Schema.optional(Schema.String),
  tokens_before: Schema.optional(Schema.Natural),
  tokens_after: Schema.optional(Schema.Natural),
  compaction_trajectory_id: Schema.optional(Schema.String),
  extensions: Schema.optional(Extensions),
});

export const ApprovalInfo = versioned({
  decision: Schema.Literals(["approved", "rejected", "timeout"]),
  authority: Schema.Literals(["user", "agent", "policy"]),
  reason: Schema.optional(Schema.String),
  reviewer: Schema.optional(Schema.String),
  decision_time: Schema.optional(Timestamp),
  extensions: Schema.optional(Extensions),
});

export const EventBranch = versioned({
  after_event_id: Schema.optional(Schema.NonEmptyString),
  reason: Schema.optional(Schema.NonEmptyString),
});

export const ExtensionPayload = versioned({
  namespace: Schema.NonEmptyString,
  data: JsonObject,
});

export const ModelMetadata = versioned({
  name: Schema.optional(Schema.String),
  provider: Schema.optional(Schema.String),
  version: Schema.optional(Schema.String),
  reasoning_effort: Schema.optional(Schema.NonEmptyString),
  reasoning_budget: Schema.optional(nonNegative),
  context_window_tokens: Schema.optional(Schema.Natural),
  supported_modalities: Schema.optional(Schema.Array(Modality)),
  parameters: Schema.optional(JsonObject),
  identifier: Schema.optional(ArdUrn),
  extensions: Schema.optional(Extensions),
});

export const SkillDefinition = versioned({
  name: Schema.NonEmptyString,
  description: Schema.optional(Schema.String),
  version: Schema.optional(Schema.String),
  uri: Schema.optional(Schema.String),
  identifier: Schema.optional(ArdUrn),
  type: Schema.optional(Schema.String),
  source: Schema.optional(BlobReference),
  extensions: Schema.optional(Extensions),
});

export const McpServerDefinition = versioned({
  name: Schema.NonEmptyString,
  transport: Schema.optional(Schema.NonEmptyString),
  uri: Schema.optional(Schema.String),
  command: Schema.optional(Schema.String),
  args: Schema.optional(Schema.Array(Schema.String)),
  version: Schema.optional(Schema.String),
  identifier: Schema.optional(ArdUrn),
  tools: Schema.optional(Schema.Array(Schema.String)),
  extensions: Schema.optional(Extensions),
});

export const SubagentDefinition = versioned({
  name: Schema.NonEmptyString,
  description: Schema.optional(Schema.String),
  model_name: Schema.optional(Schema.String),
  system_instructions: Schema.optional(Schema.String),
  allowed_tools: Schema.optional(Schema.Array(Schema.String)),
  identifier: Schema.optional(ArdUrn),
  modified_fields: Schema.optional(ModifiedFieldsMap),
  extensions: Schema.optional(Extensions),
});

export const ToolDefinition = versioned({
  name: Schema.NonEmptyString,
  title: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  input_schema: Schema.optional(JsonObject),
  output_schema: Schema.optional(JsonObject),
  annotations: Schema.optional(JsonObject),
  executor: Schema.optional(ActionExecutor),
  mcp_server: Schema.optional(Schema.String),
  identifier: Schema.optional(ArdUrn),
  extensions: Schema.optional(Extensions),
});

export const AgentMetadata = versioned({
  name: Schema.NonEmptyString,
  version: Schema.optional(Schema.String),
  role: Schema.optional(Schema.String),
  identifier: Schema.optional(ArdUrn),
  model: Schema.optional(ModelMetadata),
  system_instructions: Schema.optional(Schema.String),
  skills: Schema.optional(Schema.Array(SkillDefinition)),
  mcp_servers: Schema.optional(Schema.Array(McpServerDefinition)),
  subagents: Schema.optional(Schema.Array(SubagentDefinition)),
  tools: Schema.optional(Schema.Array(ToolDefinition)),
  modified_fields: Schema.optional(ModifiedFieldsMap),
  extensions: Schema.optional(Extensions),
});

export const AgentMetadataPatch = versioned({
  name: Schema.optional(Schema.NonEmptyString),
  version: Schema.optional(Schema.String),
  role: Schema.optional(Schema.String),
  identifier: Schema.optional(ArdUrn),
  model: Schema.optional(ModelMetadata),
  system_instructions: Schema.optional(Schema.String),
  skills: Schema.optional(Schema.Array(SkillDefinition)),
  mcp_servers: Schema.optional(Schema.Array(McpServerDefinition)),
  subagents: Schema.optional(Schema.Array(SubagentDefinition)),
  tools: Schema.optional(Schema.Array(ToolDefinition)),
  modified_fields: Schema.optional(ModifiedFieldsMap),
  extensions: Schema.optional(Extensions),
});

export const SandboxConfig = versioned({
  type: Schema.optional(Schema.String),
  image: Schema.optional(Schema.String),
  network_restricted: Schema.optional(Schema.Boolean),
  filesystem_restricted: Schema.optional(Schema.Boolean),
  writable_roots: Schema.optional(Schema.Array(Schema.String)),
  approval_mode: Schema.optional(Schema.String),
  extensions: Schema.optional(Extensions),
});

export const VcsInfo = versioned({
  system: Schema.optional(Schema.NonEmptyString),
  repo_uri: Schema.optional(Schema.String),
  root_dir: Schema.optional(Schema.String),
  branch: Schema.optional(Schema.String),
  commit: Schema.optional(Schema.String),
  dirty: Schema.optional(Schema.Boolean),
  diff: Schema.optional(BlobReference),
  extensions: Schema.optional(Extensions),
});

export const EnvironmentDefinition = versioned({
  name: Schema.optional(Schema.NonEmptyString),
  os: Schema.optional(Schema.String),
  os_version: Schema.optional(Schema.String),
  arch: Schema.optional(Schema.String),
  cwd: Schema.optional(Schema.String),
  shell: Schema.optional(Schema.String),
  identifier: Schema.optional(ArdUrn),
  sandbox: Schema.optional(SandboxConfig),
  vcs: Schema.optional(VcsInfo),
  extensions: Schema.optional(Extensions),
});
