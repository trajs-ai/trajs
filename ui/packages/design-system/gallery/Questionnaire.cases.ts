import { Questionnaire, QuestionnaireProps } from "@trajs/design-system";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";

const QuestionnaireGallery = Html.component({
  name: "Questionnaire",
  props: QuestionnaireProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    Questionnaire(h, {
      props: h.props,
      view: (questionnaire) =>
        questionnaire
          .root(h.div.class("kit-questionnaire"))
          .children(
            h.div.class("kit-questionnaire-title").children("Choose a framework"),
            h.p.class("text-sm text-muted-foreground").children("Select one option to continue."),
            h.label
              .class("kit-questionnaire-choice")
              .children(h.input.attr("type", "radio"), "Effect"),
            h.label
              .class("kit-questionnaire-choice")
              .children(h.input.attr("type", "radio"), "Other"),
          ),
    }),
});

export const QuestionnaireCases = Case.make(QuestionnaireGallery, {
  default: { props: {} },
  withItems: {
    props: {
      items: [
        {
          name: "framework",
          required: true,
          choices: [{ value: "effect" }, { value: "other" }],
        },
      ],
      shortcuts: "letters",
    },
  },
});
