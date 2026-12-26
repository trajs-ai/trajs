# docs

The TRAJS documentation site: Astro with Fumadocs, built to static files.

`content/docs/` holds the pages as MDX, and `content/docs/meta.json` orders them in the sidebar. `src/pages/docs/[...slug].astro` renders each page through the Fumadocs `Docs` island, and `src/pages/api/search.ts` emits the static search index that the dialog reads.

`vp dev` serves the site at `/docs`, and `vp build` writes it to `dist/`.
