# site

The TRAJS landing site, written with `effect/ui` and prerendered to static files by `effect/ui/html/HtmlServerVite`.

`vp dev` renders each page per request, `vp build` prerenders `index.html` and `404.html` into `dist/`, and `vp preview` serves that build. The pages are `effect/ui` components: `src/App.ts` is the routed root, `src/entry.server.ts` the server entry that prerenders them, and `src/entry.client.ts` hydrates the same markup in the browser.

Styling is Tailwind CSS 4 with tokens in `src/styles.css`.
