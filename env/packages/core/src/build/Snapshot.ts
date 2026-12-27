import { Schema } from "effect";

export const Snapshot = Schema.String.pipe(Schema.brand("Snapshot"));

export type Snapshot = typeof Snapshot.Type;
