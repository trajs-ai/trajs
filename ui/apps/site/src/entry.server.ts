/// <reference types="effect/ui/html/HtmlServerViteDocument" />
import type { HtmlServer } from "effect/ui/html";
import { layerHttp } from "effect/ui/html/HtmlServerHttp";
import { document } from "virtual:effect/ui/document";

import { App } from "#/App.ts";
import { SiteRoute } from "#/routes.ts";

// Every page is static, so the build prerenders all of them and the site needs
// no server: a request for a missing path gets the 404 page.
export default layerHttp(App, {
  routes: SiteRoute,
  base: import.meta.env.BASE_URL,
  budget: "300 millis",
  document: (rendered: HtmlServer.Rendered<unknown>) => document(rendered),
});

export const prerender = [
  SiteRoute.Home.href(),
  SiteRoute.NotFound.href({ params: { "*": "404" } }),
];
