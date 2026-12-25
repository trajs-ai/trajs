import { Schema } from "effect";
import { Response } from "effect/ai";
import { Html } from "effect/ui/html";

export const TraceProps = Schema.Struct({});

export type TraceProps = typeof TraceProps.Type;

export const TraceLineProps = Schema.Struct({
  part: Response.AllParts(),
});

export type TraceLineProps = typeof TraceLineProps.Type;

const TraceLineStatus = Schema.Literals(["running", "error", "pending"]);

type TraceLineStatus = typeof TraceLineStatus.Type;

// Derived from the part, so callers do not keep a status in sync with it.
const StreamingStatus: Partial<Record<Response.AnyPart["type"], TraceLineStatus>> = {
  "text-start": "running",
  "text-delta": "running",
  "reasoning-start": "running",
  "reasoning-delta": "running",
  "tool-params-start": "running",
  "tool-params-delta": "running",
  "tool-params-end": "pending",
  "tool-call": "pending",
  error: "error",
};

const statusOf = (part: Response.AnyPart): TraceLineStatus | undefined =>
  part.type === "tool-result"
    ? part.isFailure
      ? "error"
      : part.preliminary
        ? "running"
        : undefined
    : StreamingStatus[part.type];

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
    line: p.part("span", (b, part: TraceLineProps["part"]) =>
      b.attrs({ "data-status": statusOf(part) }),
    ),
  }),
});
