import type { Containerfile, Network, Resources } from "@trajs/env/build";
import { Schema } from "effect";

export class TaskMetadata extends Schema.Class<TaskMetadata, { readonly brand: unique symbol }>(
  "TaskMetadata",
)({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export interface EnvConfig<
  ExecEnv extends Containerfile.Any,
  GradeEnv extends Containerfile.Any,
  Resources extends Resources.Any,
  Network extends Network.Any,
> {
  execEnv: ExecEnv;
  gradeEnv: GradeEnv;
  resources: Resources;
  network: Network;
}

export type AnyEnvConfig = EnvConfig<
  Containerfile.Any,
  Containerfile.Any,
  Resources.Any,
  Network.Any
>;

export class Task<
  const Pkg extends string,
  const Id extends string,
  EnvConfig extends AnyEnvConfig,
> {
  readonly packageName: Pkg;
  readonly id: Id;
  readonly metadata: TaskMetadata;
  readonly envConfig: EnvConfig;

  constructor(options: {
    readonly packageName: Pkg;
    readonly id: Id;
    readonly metadata: TaskMetadata;
    readonly envConfig: EnvConfig;
  }) {
    this.packageName = options.packageName;
    this.id = options.id;
    this.metadata = options.metadata;
    this.envConfig = options.envConfig;
  }

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }
}
