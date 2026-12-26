import { DevTools } from "@effect/ui-devtools";
import { Effect, Layer } from "effect";
import { Router } from "effect/ui";
import { BrowserRouter, HtmlHydrate } from "effect/ui/html";

import { App } from "#/App.ts";
import { SiteRoute } from "#/routes.ts";

const Main = Layer.effectDiscard(
  HtmlHydrate.hydrateEffect(
    App,
    Router.props(SiteRoute),
    document.getElementById("app")!,
    JSON.parse(document.getElementById("state")!.textContent!),
  ),
).pipe(
  Layer.provide([
    BrowserRouter.layer({ routes: SiteRoute, base: import.meta.env.BASE_URL }),
    DevTools.layer({ position: "BottomRight" }),
  ]),
);

Main.pipe(Layer.launch, Effect.runFork);
