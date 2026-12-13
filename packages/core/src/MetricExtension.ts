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

type Outcome<Tag extends string, S extends VersionedSchema.Any> = Schema.Schema<
  Omit<S["Type"], "_tag"> & { readonly _tag: Tag }
> & { readonly "~type.make.in": Omit<S["~type.make.in"], "_tag"> };

type Outcomes<Table extends Record<string, Schema.Top>> = Schema.Schema<
  Table[keyof Table]["Type"]
> & { readonly table: Table };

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
  // SAFETY: `TaggedUnion` replaces each payload's tag and fills it in when
  // constructing the payload, which is the shape `Outcome` states.
  readonly dataSchema = VersionedSchema.TaggedUnion({
    Success: this.success,
    Failure: this.failure,
  }) as Outcomes<{
    readonly Success: Outcome<"Success", Success>;
    readonly Failure: Outcome<"Failure", Failure>;
  }>;

  get tag(): `${Pkg}/${Id}` {
    return `${this.packageName}/${this.id}`;
  }

  makeSuccess(data: Omit<Success["~type.make.in"], "_tag">) {
    return { _tag: this.tag, data: this.dataSchema.table.Success.make(data) } as const;
  }

  makeFailure(data: Omit<Failure["~type.make.in"], "_tag">) {
    return { _tag: this.tag, data: this.dataSchema.table.Failure.make(data) } as const;
  }
}

export const make = <
  const Pkg extends string,
  const Id extends string,
  Success extends VersionedSchema.Any,
  Failure extends VersionedSchema.Any,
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
  readonly success: Success;
  readonly failure: Failure;
}): MetricExtension<Pkg, Id, Success, Failure> =>
  new MetricExtension({
    packageName,
    id,
    metadata: new MetricExtensionMetadata({ name, description }),
    success,
    failure,
  });

export type Any = MetricExtension<string, string, VersionedSchema.Any, VersionedSchema.Any>;

export { Empty };
