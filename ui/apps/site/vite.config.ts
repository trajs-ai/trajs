import { DevToolsVite } from "@effect/ui-devtools/node";
import tailwindcss from "@tailwindcss/vite";
import { plugin as htmlServer } from "effect/ui/html/HtmlServerVite";
import { defineConfig } from "vite-plus";

// A project site answers under its repository's path (`/trajs/`), which the
// Pages workflow hands in as `SITE_BASE_PATH`; a domain puts the site at `/`.
const base = process.env.SITE_BASE_PATH ?? "/";

export default defineConfig({
  base,
  plugins: [tailwindcss(), htmlServer({ entry: "/src/entry.server.ts" }), DevToolsVite.plugin()],
});
