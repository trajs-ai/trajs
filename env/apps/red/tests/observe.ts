import { subscribe } from "node:diagnostics_channel";
import { writeFileSync } from "node:fs";
import { IncomingMessage, ServerResponse } from "node:http";

import { Predicate } from "effect";

subscribe("http.server.request.start", (event) => {
  if (!Predicate.hasProperty(event, "request") || !Predicate.hasProperty(event, "response")) return;

  const { request, response } = event;

  if (!(request instanceof IncomingMessage) || !(response instanceof ServerResponse)) return;

  if (request.method !== "POST" || request.url !== "/process") return;

  const label = request.headers["x-red-observe"];

  if (label !== "exit" && label !== "first" && label !== "second") return;

  request.once("end", () => writeFileSync(label + ".received", ""));
  response.once("close", () =>
    writeFileSync(label + (response.writableFinished ? ".finished" : ".aborted"), ""),
  );
});
