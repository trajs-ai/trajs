import { Attachment, AttachmentProps } from "@trajs/design-system";
import { Schema } from "effect";
import { Prompt } from "effect/ai";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";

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
          .root(h.div.class("kit-attachment"))
          .children(attachment.fileName ?? "unnamed", attachment.mediaType ?? "unknown"),
    }),
});

const report = Prompt.filePart({
  mediaType: "application/pdf",
  fileName: "report.pdf",
  data: "JVBERi0=",
});

export const AttachmentCases = Case.make(AttachmentGallery, {
  done: { props: { part: report } },
  uploading: { props: { part: report, state: "uploading", size: "sm" } },
  error: { props: { part: report, state: "error", orientation: "vertical" } },
});
