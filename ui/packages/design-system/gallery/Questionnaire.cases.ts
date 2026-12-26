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
        questionnaire.root(h.div.class("kit-questionnaire")).children("Question"),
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
