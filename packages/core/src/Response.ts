import { Schema } from "effect";
import { Part } from "effect/ai/Response";

import * as Toolkit from "#/Toolkit.ts";

export * from "effect/ai/Response";

// `Part` types tool calls and results from the toolkit. The loose `Part()`
// member keeps parts of tools the toolkit does not know decodable.
export const Response = <Toolkit extends Toolkit.Any>({ toolkit }: { toolkit: Toolkit }) =>
  Schema.Union([Part(toolkit), Part()]);
