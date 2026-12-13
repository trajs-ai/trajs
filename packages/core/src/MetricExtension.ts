import { VersionedSchema } from "@trajs/utils";
import { Data, Schema } from "effect";

import { Empty } from "#/internal/schema.ts";

export class MetricExtensionMetadata extends Schema.Class<
  MetricExtensionMetadata,
  { readonly brand: unique symbol }
>("MetricExtensionMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export class MetricExtension<
  Pkg extends string,
  Id extends string,
  Success extends VersionedSchema.Any,
  Failure extends VersionedSchema.Any,
> extends Data.Class<{
  packageName: Pkg;
  id: Id;
  metadata?: MetricExtensionMetadata;
  success: Success;
  failure: Failure;
}> {
  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }
}

// FIXME: pinning `Success` or `Failure` without passing it states `Empty` as
// that schema.
// SAFETY: a given `success` or `failure` is that `Success` or `Failure`;
// without one, it is its default, `Empty`.
export const make = <
  const Pkg extends string,
  const Id extends string,
  Success extends VersionedSchema.Any = typeof Empty,
  Failure extends VersionedSchema.Any = typeof Empty,
>({
  packageName,
  id,
  name,
  description,
  success,
  failure,
}: {
  readonly packageName: Pkg;
  readonly id: Id;
  readonly name?: string;
  readonly description?: string;
  readonly success?: Success;
  readonly failure?: Failure;
}): MetricExtension<Pkg, Id, Success, Failure> =>
  new MetricExtension({
    packageName,
    id,
    metadata: new MetricExtensionMetadata({ name, description }),
    success: (success ?? Empty) as Success,
    failure: (failure ?? Empty) as Failure,
  });

export type Any = MetricExtension<string, string, VersionedSchema.Any, VersionedSchema.Any>;
