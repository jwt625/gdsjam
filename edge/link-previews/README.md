# Link previews

`gdsjam.com` is static (GitHub Pages, proxied by Cloudflare), and sites that show link previews read the page head without
running the app. This worker puts the title, text and card of an example into the head when a link opens that example:
`?example=<id>`, `?url=<file of an example>`, or an old LVS link. All other links show the default card from `index.html`.

New examples need no worker deploy: the worker reads `og/index.json`, which the site build writes. Deploy the worker only
when `worker.js` changes, after the site release that carries `og/index.json`:

```sh
cd edge/link-previews
npx wrangler deploy --route "gdsjam.com/*"
```

Settings of the Cloudflare zone (dashboard, Workers Routes):

- `gdsjam.com/*`: request limit failure mode "Fail open", so the site stays up when the daily request limit is reached.
- `gdsjam.com/assets/*`, `gdsjam.com/og/*`, `gdsjam.com/previews/*`: routes without a worker, which keeps files out of the count.

Local test: `pnpm build && pnpm preview --port 47411`, then
`npx wrangler dev --port 47412 --local-upstream 127.0.0.1:47411 --upstream-protocol http` in this folder.

Remove: delete the `gdsjam.com/*` route. Links then show the default card.
