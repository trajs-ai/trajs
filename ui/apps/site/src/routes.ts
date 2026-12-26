import { Predicate } from "effect";
import { Route } from "effect/ui";

import { docsUrl, siteName } from "#/shared.ts";

export const SiteRoute = Route.union({
  Home: Route.make("/"),
  NotFound: Route.make("/*"),
});

export type SiteRoute = typeof SiteRoute.Type;

// Printed per render: a link's base comes from the Router the app renders
// under, which a module-level constant would miss.
export const links = () =>
  [
    { label: "Home", href: SiteRoute.Home.href() },
    { label: "Docs", href: docsUrl },
  ] as const;

export const isNotFound = Predicate.isTagged("NotFound");

export const titleOf = (route: SiteRoute): string =>
  isNotFound(route) ? `Not Found | ${siteName}` : siteName;
