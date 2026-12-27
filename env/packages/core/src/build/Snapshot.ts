import { Schema } from "effect";

const Command = Schema.TupleWithRest(Schema.Tuple([Schema.NonEmptyString]), [Schema.String]);

export class Snapshot extends Schema.Class<Snapshot, { readonly brand: unique symbol }>("Snapshot")(
  {
    artifact: Schema.Struct({
      reference: Schema.NonEmptyString,
      digest: Schema.NonEmptyString,
    }),
    start: Schema.Struct({
      cmd: Command,
      ready: Schema.optional(Schema.Struct({ cmd: Command })),
    }),
  },
) {}
