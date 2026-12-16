import { VersionedSchema } from "@trajs/utils";
import { Context, Data, Layer, Schema } from "effect";

import * as Internal from "#/internal/extension.ts";
import { Empty } from "#/internal/schema.ts";

declare const RefTypeId: unique symbol;

export interface Ref<Ext> {
  readonly [RefTypeId]: Ext;
}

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
  // SAFETY: `TaggedUnion` fills each payload's tag on construct, which is the `Outcome` shape.
  readonly dataSchema = VersionedSchema.TaggedUnion({
    Success: this.success,
    Failure: this.failure,
  }) as Outcomes<{
    readonly Success: Outcome<"Success", Success>;
    readonly Failure: Outcome<"Failure", Failure>;
  }>;

  get tag(): `${Pkg}/${Id}` {
    return Internal.tagOf(this);
  }

  makeSuccess(data: Omit<Success["~type.make.in"], "_tag">) {
    return { _tag: this.tag, data: this.dataSchema.table.Success.make(data) } as const;
  }

  makeFailure(data: Omit<Failure["~type.make.in"], "_tag">) {
    return { _tag: this.tag, data: this.dataSchema.table.Failure.make(data) } as const;
  }
}

export type Service<
  Pkg extends string,
  Id extends string,
  Success extends VersionedSchema.Any,
  Failure extends VersionedSchema.Any,
> = Context.Service<
  Ref<MetricExtension<Pkg, Id, Success, Failure>>,
  MetricExtension<Pkg, Id, Success, Failure>
> & {
  readonly layer: Layer.Layer<Ref<MetricExtension<Pkg, Id, Success, Failure>>>;
  readonly tag: `${Pkg}/${Id}`;
};

export const makeService = <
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
}): Service<Pkg, Id, Success, Failure> => {
  const ext = new MetricExtension({
    packageName,
    id,
    metadata: new MetricExtensionMetadata({ name, description }),
    success,
    failure,
  });

  return Internal.service<Ref<typeof ext>, typeof ext>("metric", ext);
};

export type Any = MetricExtension<string, string, VersionedSchema.Any, VersionedSchema.Any>;

export { Empty };
