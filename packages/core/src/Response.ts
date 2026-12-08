import { Schema } from "effect";
import { Part } from "effect/ai/Response";

import * as Toolkit from "#/Toolkit.ts";

export * from "effect/ai/Response";

export const Response = <Toolkit extends Toolkit.Any>({ toolkit }: { toolkit: Toolkit }) =>
  Schema.Union([Part(toolkit), Part()]);

export type Response<Toolkit extends Toolkit.Any> = Schema.Schema.Type<
  ReturnType<typeof Response<Toolkit>>
>;

export type ResponseEncoded<Toolkit extends Toolkit.Any> = Schema.Codec.Encoded<
  typeof Response<Toolkit>
>;
