import { Schema } from "effect";

import { CanonicalAction, CanonicalActionEvent } from "#/CanonicalAction.ts";
import {
  ActionExecutor,
  ActionType,
  AgentMetadata,
  AgentMetadataPatch,
  ApprovalInfo,
  ArdUrn,
  Citation,
  CompactionInfo,
  ContentPart,
  ContentPartEvent,
  DocumentType,
  EnvironmentDefinition,
  ErrorInfo,
  EventBranch,
  ExtensionPayload,
  Extensions,
  FinalMetrics,
  JsonObject,
  ModifiedFieldsMap,
  ModelMetadata,
  OutputContentPart,
  OutputContentPartEvent,
  Principal,
  StepMetrics,
  StepSource,
  StopReason,
  Timestamp,
  TrajectoryLineageReason,
  TrajectoryStatus,
} from "#/Common.ts";
import { optionalFields, positive, versioned } from "#/internal/schema.ts";

export const Session = versioned({
  title: Schema.optional(Schema.String),
  principal: Schema.optional(Principal),
  start_time: Schema.optional(Timestamp),
  end_time: Schema.optional(Timestamp),
  final_metrics: Schema.optional(FinalMetrics),
  tags: Schema.optional(Schema.Array(Schema.String)),
  extensions: Schema.optional(Extensions),
});

export const SessionPatch = versioned({
  title: Schema.optional(Schema.String),
  principal: Schema.optional(Principal),
  tags: Schema.optional(Schema.Array(Schema.String)),
  final_metrics: Schema.optional(FinalMetrics),
  extensions: Schema.optional(Extensions),
});

export const Action = versioned({
  action_id: Schema.NonEmptyString,
  event_ids: Schema.optional(Schema.Array(Schema.NonEmptyString)),
  type: Schema.optional(ActionType),
  parent_action_id: Schema.optional(Schema.NonEmptyString),
  executor: Schema.optional(ActionExecutor),
  environment_name: Schema.optional(Schema.NonEmptyString),
  task_id: Schema.optional(Schema.String),
  task_detached: Schema.optional(Schema.Boolean),
  errored: Schema.optional(Schema.Boolean),
  error: Schema.optional(ErrorInfo),
  name: Schema.NonEmptyString,
  uri: Schema.optional(ArdUrn),
  arguments: Schema.optional(JsonObject),
  approval: Schema.optional(ApprovalInfo),
  output: Schema.optional(Schema.Array(OutputContentPart)),
  canonical: Schema.optional(CanonicalAction),
  model: Schema.optional(ModelMetadata),
  metrics: Schema.optional(StepMetrics),
  start_time: Schema.optional(Timestamp),
  end_time: Schema.optional(Timestamp),
  modified_fields: Schema.optional(ModifiedFieldsMap),
  extensions: Schema.optional(Extensions),
});

export const ActionEvent = versioned({
  action_id: Schema.NonEmptyString,
  event_ids: Schema.optional(Schema.Array(Schema.NonEmptyString)),
  type: Schema.optional(ActionType),
  parent_action_id: Schema.optional(Schema.NonEmptyString),
  executor: Schema.optional(ActionExecutor),
  environment_name: Schema.optional(Schema.NonEmptyString),
  task_id: Schema.optional(Schema.String),
  task_detached: Schema.optional(Schema.Boolean),
  errored: Schema.optional(Schema.Boolean),
  error: Schema.optional(ErrorInfo),
  name: Schema.optional(Schema.NonEmptyString),
  uri: Schema.optional(ArdUrn),
  arguments: Schema.optional(JsonObject),
  approval: Schema.optional(ApprovalInfo),
  output: Schema.optional(Schema.Array(OutputContentPartEvent)),
  canonical: Schema.optional(CanonicalActionEvent),
  model: Schema.optional(ModelMetadata),
  metrics: Schema.optional(StepMetrics),
  start_time: Schema.optional(Timestamp),
  end_time: Schema.optional(Timestamp),
  modified_fields: Schema.optional(ModifiedFieldsMap),
  extensions: Schema.optional(Extensions),
});

const stepFields = {
  event_ids: Schema.optional(Schema.Array(Schema.NonEmptyString)),
  original_trajectory_id: Schema.optional(Schema.NonEmptyString),
  original_trajectory_reason: Schema.optional(TrajectoryLineageReason),
  source: StepSource,
  agent_name: Schema.optional(Schema.NonEmptyString),
  start_time: Schema.optional(Timestamp),
  end_time: Schema.optional(Timestamp),
  model: Schema.optional(ModelMetadata),
  compaction: Schema.optional(CompactionInfo),
  citations: Schema.optional(Schema.Array(Citation)),
  error: Schema.optional(ErrorInfo),
  stop_reason: Schema.optional(StopReason),
  metrics: Schema.optional(StepMetrics),
  modified_fields: Schema.optional(ModifiedFieldsMap),
  extensions: Schema.optional(Extensions),
};

export const Step = versioned({
  step_id: positive,
  ...stepFields,
  content: Schema.optional(Schema.Array(ContentPart)),
  actions: Schema.optional(Schema.Array(Action)),
});

export const StepEvent = versioned({
  step_id: Schema.optional(positive),
  ...stepFields,
  content: Schema.optional(Schema.Array(ContentPartEvent)),
  actions: Schema.optional(Schema.Array(ActionEvent)),
});

const hasPayload = (value: {
  readonly session?: unknown;
  readonly trajectory?: unknown;
  readonly step?: unknown;
  readonly action?: unknown;
}) =>
  value.session !== undefined ||
  value.trajectory !== undefined ||
  value.step !== undefined ||
  value.action !== undefined;

const trajectoryEventPayload = (value: {
  readonly branch?: unknown;
  readonly session?: unknown;
  readonly trajectory?: unknown;
  readonly step?: unknown;
  readonly action?: unknown;
}) => {
  const payloads = [value.session, value.trajectory, value.step, value.action].filter(
    (payload) => payload !== undefined,
  );

  if (payloads.length > 1) return "Expected a single session, trajectory, step, or action payload";

  if (
    value.branch !== undefined &&
    (value.session !== undefined || value.trajectory !== undefined || value.action !== undefined)
  )
    return "Expected branch to stand alone or pair with step";

  if (value.branch === undefined && !hasPayload(value)) return "Expected a payload or branch";

  return undefined;
};

const trajectoryFields = {
  parent_trajectory_id: Schema.optional(Schema.NonEmptyString),
  parent_reason: Schema.optional(TrajectoryLineageReason),
  parent_event_id: Schema.optional(Schema.NonEmptyString),
  parent_action_id: Schema.optional(Schema.NonEmptyString),
  parent_step_id: Schema.optional(positive),
  parent_steps_excluded: Schema.optional(Schema.Boolean),
  ancestor_trajectory_ids: Schema.optional(Schema.Array(Schema.NonEmptyString)),
  child_trajectory_ids: Schema.optional(Schema.Array(Schema.NonEmptyString)),
  trajectory_depth: Schema.optional(Schema.Natural),
  version: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
  principal: Schema.optional(Principal),
  status: Schema.optional(TrajectoryStatus),
  error: Schema.optional(ErrorInfo),
  start_time: Schema.optional(Timestamp),
  end_time: Schema.optional(Timestamp),
  agent: Schema.optional(AgentMetadata),
  environments: Schema.optional(Schema.Array(EnvironmentDefinition)),
  step_count: Schema.optional(Schema.Natural),
  first_step_id: Schema.optional(positive),
  final_metrics: Schema.optional(FinalMetrics),
  tags: Schema.optional(Schema.Array(Schema.String)),
  notes: Schema.optional(Schema.String),
  modified_fields: Schema.optional(ModifiedFieldsMap),
  extensions: Schema.optional(Extensions),
};

export const Trajectory = versioned({ ...trajectoryFields, agent: AgentMetadata });

export const ManifestTrajectory = versioned({
  ...optionalFields(trajectoryFields),
  agent: Schema.optional(AgentMetadataPatch),
});

export const TrajectoryPatch = versioned({
  parent_trajectory_id: Schema.optional(Schema.NonEmptyString),
  parent_reason: Schema.optional(TrajectoryLineageReason),
  parent_event_id: Schema.optional(Schema.NonEmptyString),
  parent_action_id: Schema.optional(Schema.NonEmptyString),
  parent_steps_excluded: Schema.optional(Schema.Boolean),
  version: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
  principal: Schema.optional(Principal),
  status: Schema.optional(TrajectoryStatus),
  error: Schema.optional(ErrorInfo),
  agent: Schema.optional(AgentMetadataPatch),
  environments: Schema.optional(Schema.Array(EnvironmentDefinition)),
  final_metrics: Schema.optional(FinalMetrics),
  tags: Schema.optional(Schema.Array(Schema.String)),
  notes: Schema.optional(Schema.String),
  modified_fields: Schema.optional(ModifiedFieldsMap),
  extensions: Schema.optional(Extensions),
});

export const TrajectoryEvent = versioned({
  event_id: Schema.NonEmptyString,
  branch: Schema.optional(EventBranch),
  seq: Schema.optional(positive),
  timestamp: Timestamp,
  response_id: Schema.optional(Schema.NonEmptyString),
  session: Schema.optional(SessionPatch),
  trajectory: Schema.optional(TrajectoryPatch),
  step: Schema.optional(StepEvent),
  action: Schema.optional(ActionEvent),
  extensions: Schema.optional(Extensions),
}).check(Schema.makeFilter(trajectoryEventPayload));

export const SessionRecord = versioned({
  type: Schema.tag("session"),
  session_id: Schema.NonEmptyString,
  session: Session,
});

export const TrajectoryRecord = versioned({
  type: Schema.tag("trajectory"),
  session_id: Schema.optional(Schema.NonEmptyString),
  trajectory_id: Schema.NonEmptyString,
  trajectory: Trajectory,
});

export const ManifestTrajectoryRecord = versioned({
  type: Schema.tag("trajectory"),
  session_id: Schema.optional(Schema.NonEmptyString),
  trajectory_id: Schema.NonEmptyString,
  trajectory: ManifestTrajectory,
});

export const StepRecord = versioned({
  type: Schema.tag("step"),
  session_id: Schema.optional(Schema.NonEmptyString),
  trajectory_id: Schema.NonEmptyString,
  step: Step,
});

export const DocumentManifest = versioned({
  sessions: Schema.optional(Schema.Array(SessionRecord)),
  trajectories: Schema.optional(Schema.Array(ManifestTrajectoryRecord)),
});

export const DocumentMeta = versioned({
  schema_version: Schema.tag("ATIF-v2.0"),
  document_type: DocumentType,
  create_time: Schema.optional(Timestamp),
  manifest: Schema.optional(DocumentManifest),
  extensions: Schema.optional(Extensions),
});

export const MetaRecord = versioned({
  type: Schema.tag("meta"),
  meta: DocumentMeta,
});

export const EventRecord = versioned({
  type: Schema.tag("event"),
  session_id: Schema.optional(Schema.NonEmptyString),
  trajectory_id: Schema.optional(Schema.NonEmptyString),
  event: TrajectoryEvent,
}).check(
  Schema.makeFilter((value) => {
    if (value.event.session !== undefined)
      return value.session_id !== undefined && value.trajectory_id === undefined
        ? undefined
        : "Expected session_id without trajectory_id on a session event";

    return value.trajectory_id !== undefined ? undefined : "Expected trajectory_id";
  }),
);

export const ExtensionRecord = versioned({
  type: Schema.tag("extension"),
  session_id: Schema.optional(Schema.NonEmptyString),
  trajectory_id: Schema.optional(Schema.NonEmptyString),
  extension: ExtensionPayload,
});

export const AtifRecord = Schema.Union([
  MetaRecord,
  EventRecord,
  SessionRecord,
  TrajectoryRecord,
  StepRecord,
  ExtensionRecord,
]);
