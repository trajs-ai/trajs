import type { Extkits, Session } from "@trajs/core";

export interface HarnessState<Extkits extends Extkits.Any> {
  readonly turnStart: number;
  readonly response: Session.ResponsePart<Extkits["toolkit"], Extkits["extraExtkit"]>;
}
