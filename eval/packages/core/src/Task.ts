import type {
  ExtensionKits,
  MetricExtensionKit,
  MetricPlugin,
  TrajectoryFile,
  TrajectoryError,
} from "@trajs/core";
import type { Capability, Template } from "@trajs/env/build";
import type { Harness } from "@trajs/harness";
import { VersionedSchema } from "@trajs/utils";
import { Context, Effect, Layer, Schema } from "effect";

export class TaskMetadata extends Schema.Class<TaskMetadata, { readonly brand: unique symbol }>(
  "TaskMetadata",
)({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

type MetricKitsOf<Plugins extends ReadonlyArray<MetricPlugin.Any>> = {
  readonly [Index in keyof Plugins]: MetricPlugin.ProduceOf<Plugins[Index]>;
};

export type ExtkitsOf<Plugins extends ReadonlyArray<MetricPlugin.Any>> = ExtensionKits.FromMetric<
  MetricExtensionKit.Merged<MetricKitsOf<Plugins>>
>;

export type Task<
  Pkg extends string,
  Id extends string,
  Grade extends VersionedSchema.Any,
  C extends Capability,
  Plugins extends ReadonlyArray<MetricPlugin.Any>,
  RunError = never,
  RunRequirements = never,
  GradeError = never,
  GradeRequirements = never,
> = Readonly<{
  tag: `${Pkg}/${Id}`;
  packageName: Pkg;
  id: Id;
  metadata: TaskMetadata;
  environment: Template.Template<C>;
  gradeSchema: Grade;
  metricPlugins: Plugins;
  run: () => Effect.Effect<void, RunError, Harness.Any | RunRequirements>;
  grader: (
    trajectory: TrajectoryFile.TrajectoryFile<ExtkitsOf<Plugins>>,
  ) => Effect.Effect<Schema.Schema.Type<Grade>, GradeError | TrajectoryError, GradeRequirements>;
}>;

export type Any = Task<
  string,
  string,
  VersionedSchema.Any,
  Capability,
  ReadonlyArray<MetricPlugin.Any>,
  any,
  any,
  any,
  any
>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Grade extends VersionedSchema.Any,
  C extends Capability,
  const Plugins extends ReadonlyArray<MetricPlugin.Any>,
  RunError = never,
  RunRequirements = never,
  GradeError = never,
  GradeRequirements = never,
>({
  packageName,
  id,
  name,
  description,
  environment,
  gradeSchema,
  metricPlugins,
  run,
  grader,
}: Readonly<{
  packageName: Pkg;
  id: Id;
  name?: string;
  description?: string;
  environment: Template.Template<C>;
  gradeSchema: Grade;
  metricPlugins: Plugins;
  run: () => Effect.Effect<void, RunError, Harness.Any | RunRequirements>;
  grader: (
    trajectory: TrajectoryFile.TrajectoryFile<ExtkitsOf<Plugins>>,
  ) => Effect.Effect<Schema.Schema.Type<Grade>, GradeError | TrajectoryError, GradeRequirements>;
}>) => {
  const Service = Context.Service<
    Task<Pkg, Id, Grade, C, Plugins, RunError, RunRequirements, GradeError, GradeRequirements>
  >(`${packageName}/${id}/Task`);

  const task: Task<
    Pkg,
    Id,
    Grade,
    C,
    Plugins,
    RunError,
    RunRequirements,
    GradeError,
    GradeRequirements
  > = {
    tag: `${packageName}/${id}` as const,
    packageName,
    id,
    metadata: new TaskMetadata({ name, description }),
    environment,
    gradeSchema,
    metricPlugins,
    run,
    grader,
  };

  const layer = Layer.succeed(Service, task);

  return Object.assign(Service, task, { layer });
};
