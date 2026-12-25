import { Schema } from "effect";
import { Html } from "effect/ui/html";

export const TraceProps = Schema.Struct({});

export type TraceProps = typeof TraceProps.Type;

export const TraceLineProps = Schema.Struct({
  status: Schema.optional(Schema.Literals(["running", "error", "pending"])),
});

export type TraceLineProps = typeof TraceLineProps.Type;

export const TraceCollapsibleProps = Schema.Struct({
  open: Schema.optional(Schema.Boolean),
  defaultOpen: Schema.optional(Schema.Boolean),
});

export type TraceCollapsibleProps = typeof TraceCollapsibleProps.Type;

export const TraceCollapsibleContentProps = Schema.Struct({
  keepMounted: Schema.optional(Schema.Boolean),
});

export type TraceCollapsibleContentProps = typeof TraceCollapsibleContentProps.Type;

export const Trace = Html.component({
  name: "Trace",
  props: TraceProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => ({
    root: p.part("div", (b) => b),
  }),
});
