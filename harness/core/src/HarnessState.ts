import type { Extkits, Session } from "@trajs/core";

/**
 * The trajectory state a plugin reads when its event surface is called.
 *
 * **Details**
 *
 * `turnStart` indexes the response that ends the round, and it is the cut of the view.
 * The view holds the parts before `turnStart`, then the parts earlier plugins of the round appended.
 * A metric part appended after `turnStart` therefore takes effect from the next round on.
 * `response` is the part at `turnStart`, so a plugin names it without a lookup.
 *
 * @stability stable
 * @category models
 */
export interface HarnessState<Extkits extends Extkits.Any> {
  readonly turnStart: number;
  readonly response: Session.ResponsePart<Extkits["toolkit"], Extkits["extraExtkit"]>;
}
