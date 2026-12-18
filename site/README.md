# MC# website

The site at https://plertube2bd.github.io/mcs/ is built from `docs/` (English) and `docs/ko/` (Korean).

```sh
cd site
npm ci
npm run build      # writes site/dist
npm run check      # every relative link and #anchor in dist must resolve
npm run serve      # http://localhost:8080 (needs network the first time: npx http-server)
```

- `build.mjs` turns the Markdown into pages, rewrites links (`.md` to `.html`, example files to viewer pages, anything outside `docs/` to GitHub) and writes the search index.
- `lib/templates.mjs` holds the page layout, the home page and all site text in both languages.
- `data/home-demo.json` is the code-to-commands example on the home page. It is generated with the real compiler:
  run `npm run gen` (needs `mcs` on PATH) after the compiler's output for that example changes, and commit the file.
- `src/` holds the CSS, the script (search and the demo) and the logo.

Deploy: `.github/workflows/pages.yml` builds and publishes on every push to `main` that touches `docs/` or `site/`.
