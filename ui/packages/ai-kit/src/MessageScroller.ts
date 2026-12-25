import { Schema } from "effect";
import { Html } from "effect/ui/html";

export const MessageScrollerScrollBehavior = Schema.Literals(["auto", "instant", "smooth"]);

export type MessageScrollerScrollBehavior = typeof MessageScrollerScrollBehavior.Type;

export const MessageScrollerProps = Schema.Struct({
  autoScroll: Schema.optional(Schema.Boolean),
  defaultScrollPosition: Schema.optional(Schema.Literals(["start", "end", "last-anchor"])),
  scrollEdgeThreshold: Schema.optional(Schema.Finite),
  scrollPreviousItemPeek: Schema.optional(Schema.Finite),
  scrollMargin: Schema.optional(Schema.Finite),
  preserveScrollOnPrepend: Schema.optional(Schema.Boolean),
});

export type MessageScrollerProps = typeof MessageScrollerProps.Type;

export const MessageScrollerScrollable = Schema.Struct({
  start: Schema.Boolean,
  end: Schema.Boolean,
});

export type MessageScrollerScrollable = typeof MessageScrollerScrollable.Type;

export const MessageScrollerVisibility = Schema.Struct({
  currentAnchorId: Schema.NullOr(Schema.String),
  visibleMessageIds: Schema.Array(Schema.String),
});

export type MessageScrollerVisibility = typeof MessageScrollerVisibility.Type;

export const MessageScrollerItemProps = Schema.Struct({
  messageId: Schema.optional(Schema.String),
  scrollAnchor: Schema.optional(Schema.Boolean),
});

export type MessageScrollerItemProps = typeof MessageScrollerItemProps.Type;

export const MessageScrollerScrollOptions = Schema.Struct({
  align: Schema.optional(Schema.Literals(["start", "center", "end", "nearest"])),
  behavior: Schema.optional(MessageScrollerScrollBehavior),
  scrollMargin: Schema.optional(Schema.Finite),
});

export type MessageScrollerScrollOptions = typeof MessageScrollerScrollOptions.Type;

export const MessageScrollerButtonProps = Schema.Struct({
  behavior: Schema.optional(MessageScrollerScrollBehavior),
  direction: Schema.optional(Schema.Literals(["start", "end"])),
});

export type MessageScrollerButtonProps = typeof MessageScrollerButtonProps.Type;

const MessageScrollerModel = Schema.Struct({
  pendingDefaultScroll: Schema.Boolean,
  scrollable: MessageScrollerScrollable,
  visibility: MessageScrollerVisibility,
});

export const MessageScroller = Html.component({
  name: "MessageScroller",
  props: MessageScrollerProps,
  model: MessageScrollerModel,
  message: Schema.Never,
}).make({
  init: () => ({
    pendingDefaultScroll: true,
    scrollable: { start: false, end: false },
    visibility: { currentAnchorId: null, visibleMessageIds: [] },
  }),
  update: ($) => $.model,
  parts: (p) => ({
    root: p.part("div", (b) => b),
  }),
});
