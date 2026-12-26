import { Schema } from "effect";
import { Head, Router, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { Button } from "effect/ui/kit";

import { isNotFound, links, SiteRoute, titleOf } from "#/routes.ts";
import { docsUrl, siteName } from "#/shared.ts";

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: SiteRoute },
});

export type AppMessage = typeof AppMessage.Type;

const AppDef = Html.component({
  name: "App",
  props: Schema.Struct({ route: SiteRoute }),
  model: Schema.Struct({ route: SiteRoute }),
  message: AppMessage,
});

const Header = AppDef.fragment((h) =>
  h.header
    .class("flex items-center justify-between border-b border-border px-6 py-4")
    .children(
      h.span.class("font-semibold").children(siteName),
      h.nav
        .class("flex items-center gap-4 text-sm")
        .children(
          links().map((link) =>
            h.a
              .key(link.label)
              .attr("href", link.href)
              .class("text-muted-foreground hover:text-foreground")
              .children(link.label),
          ),
        ),
    ),
);

const Hero = AppDef.fragment((h) =>
  h.main
    .class("mx-auto flex max-w-3xl flex-1 flex-col justify-center gap-8 px-6 py-24")
    .children(
      h.h1
        .class("text-5xl font-semibold tracking-tight text-balance")
        .children("Record, analyze and exchange agent trajectories."),
      h.p
        .class("text-lg text-muted-foreground text-pretty")
        .children(
          "TRAJS is an ecosystem for trajectory: one typed, timestamped record of a model session, with the tooling that carries it through analysis and exchange.",
        ),
      h.div
        .class("flex flex-wrap gap-3")
        .children(
          Button(h)
            .class(
              "inline-flex h-9 items-center rounded-lg bg-accent px-4 text-sm font-medium text-accent-foreground",
            )
            .children("Get started"),
          h.a
            .attr("href", docsUrl)
            .class(
              "inline-flex h-9 items-center rounded-lg border border-border px-4 text-sm font-medium",
            )
            .children("Read the docs"),
        ),
    ),
);

const HomePage = AppDef.fragment((h) =>
  h.div
    .class("flex min-h-svh flex-col")
    .children(
      Header(h),
      Hero(h),
      h.footer
        .class("border-t border-border px-6 py-6 text-sm text-muted-foreground")
        .children("MITNC-1.0 licensed. Built with effect/ui."),
    ),
);

const NotFoundPage = AppDef.fragment((h, path: string) =>
  h.main
    .class("mx-auto flex min-h-svh max-w-xl flex-col justify-center gap-4 px-6")
    .children(
      h.h1.class("text-4xl font-semibold tracking-tight").children("404 — Page Not Found"),
      h.p.class("text-muted-foreground").children(`The path "${path}" was not found.`),
      h.a
        .attr("href", SiteRoute.Home.href())
        .class("w-fit underline underline-offset-4")
        .children("← Back home"),
    ),
);

export const App = AppDef.make({
  init: ($) => ({ route: $.props.route }),
  update: {
    ChangedRoute: ($, { route }) => $.evolve({ route }),
  },
  subscriptions: ({ model }) => [
    Router.subscription(SiteRoute, model.route, (route) => AppMessage.ChangedRoute({ route })),
  ],
  head: ({ model }) => [
    Head.title(titleOf(model.route)),
    HtmlHead.lang("en"),
    HtmlHead.meta({ name: "color-scheme", content: "light dark" }),
  ],
  view: (h, model) =>
    isNotFound(model.route) ? NotFoundPage(h, SiteRoute.printPath(model.route)) : HomePage(h),
});
