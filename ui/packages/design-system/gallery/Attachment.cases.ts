import { Attachment, AttachmentProps } from "@trajs/design-system";
import { Schema } from "effect";
import { Prompt } from "effect/ai";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";

const sizeClasses = {
  default: "kit-attachment-size-default",
  sm: "kit-attachment-size-sm",
  xs: "kit-attachment-size-xs",
} as const;

const orientationClasses = {
  horizontal: "kit-attachment-orientation-horizontal",
  vertical: "kit-attachment-orientation-vertical",
} as const;

const AttachmentGallery = Html.component({
  name: "Attachment",
  props: AttachmentProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    Attachment(h, {
      props: h.props,
      view: (attachment) =>
        attachment
          .root(h.div)
          .class(
            [
              "kit-attachment",
              sizeClasses[h.props.size ?? "default"],
              orientationClasses[h.props.orientation ?? "horizontal"],
            ].join(" "),
          )
          .children(
            h.div.class("kit-attachment-media").attr("aria-hidden", "true").children("PDF"),
            h.div
              .class("kit-attachment-content")
              .children(
                h.span.class("kit-attachment-title").children(attachment.fileName ?? "unnamed"),
                h.span
                  .class("kit-attachment-description")
                  .children(attachment.mediaType ?? "unknown", " · ", h.props.state ?? "done"),
              ),
          ),
    }),
});

const report = Prompt.filePart({
  mediaType: "application/pdf",
  fileName: "report.pdf",
  data: "JVBERi0=",
});

export const AttachmentCases = Case.make(AttachmentGallery, {
  done: { props: { part: report } },
  idle: { props: { part: report, state: "idle" } },
  uploading: { props: { part: report, state: "uploading", size: "sm" } },
  processing: { props: { part: report, state: "processing", size: "xs" } },
  error: { props: { part: report, state: "error", orientation: "vertical" } },
});
