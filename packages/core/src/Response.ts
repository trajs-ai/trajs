import { Schema } from "effect";
import { Part } from "effect/ai/Response";

import type * as Toolkit from "#/Toolkit.ts";

export * from "effect/ai/Response";

export const Response = <Kit extends Toolkit.Any>({ toolkit }: { toolkit: Kit }) =>
  Schema.Union([Part(toolkit), Part()]);

export type Response<Kit extends Toolkit.Any> = Schema.Schema.Type<
  ReturnType<typeof Response<Kit>>
>;

export type ResponseEncoded<Kit extends Toolkit.Any> = Schema.Codec.Encoded<typeof Response<Kit>>;
