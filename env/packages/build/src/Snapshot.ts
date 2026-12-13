import { Schema } from "effect";

// The provider's reference to a built template, and what an environment is
// created from.
export class Snapshot extends Schema.Class<Snapshot, { readonly brand: unique symbol }>("Snapshot")(
  {
    name: Schema.String,
  },
) {}
