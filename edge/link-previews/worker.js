/**
 * Cloudflare Worker in front of gdsjam.com (GitHub Pages): link previews per example.
 *
 * Messengers and social sites read the page head without running the app, so a static page shows the same card for
 * every link. For a link that opens an example, this worker replaces the preview tags of index.html with those of the
 * example, from the deployed `og/index.json`. Everything else passes through unchanged, and so does any failure.
 */

/** Id of the example a link opens (same order as `startupLayout` in the app), or null. */
export function exampleForLink(search, index) {
	const q = new URLSearchParams(search);
	if (q.get("room")) return null;
	const url = q.get("url");
	let id = null;
	if (url) id = Object.hasOwn(index.urls, url) ? index.urls[url] : null;
	else id = q.get("example")?.trim() || (q.get("lvssel") ? index.legacy : null);
	return id && Object.hasOwn(index.examples, id) ? id : null;
}

/** Content per meta tag (`property` or `name`) for an example. */
export function metaFor(preview, pageUrl) {
	const image = new URL(preview.image, pageUrl).href;
	return {
		description: preview.description,
		"og:title": preview.title,
		"og:description": preview.description,
		"og:url": pageUrl,
		"og:image": image,
		"og:image:alt": preview.title,
		"twitter:title": preview.title,
		"twitter:description": preview.description,
		"twitter:image": image,
	};
}

async function withPreview(request, url) {
	const page = await fetch(request);
	if (!page.ok || !(page.headers.get("content-type") ?? "").includes("text/html")) return page;
	try {
		const res = await fetch(new URL("/og/index.json", url), {
			cf: { cacheTtl: 300, cacheEverything: true },
		});
		if (!res.ok) return page;
		const index = await res.json();
		const id = exampleForLink(url.search, index);
		if (!id) return page;
		const meta = metaFor(index.examples[id], url.href);
		const out = new HTMLRewriter()
			.on("title", {
				element(el) {
					el.setInnerContent(index.examples[id].title);
				},
			})
			.on("meta", {
				element(el) {
					const key = el.getAttribute("property") ?? el.getAttribute("name");
					if (key && Object.hasOwn(meta, key)) el.setAttribute("content", meta[key]);
				},
			})
			.transform(page);
		const headers = new Headers(out.headers);
		// the body differs from the file these describe
		headers.delete("etag");
		headers.delete("last-modified");
		return new Response(out.body, { status: out.status, headers });
	} catch {
		return page;
	}
}

export default {
	async fetch(request, _env, ctx) {
		ctx.passThroughOnException();
		const url = new URL(request.url);
		const isPage = url.pathname === "/" || url.pathname === "/index.html";
		const q = url.searchParams;
		if (
			!isPage ||
			request.method !== "GET" ||
			!(q.has("example") || q.has("url") || q.has("lvssel"))
		)
			return fetch(request);
		// conditional requests would be answered for the unchanged file
		const headers = new Headers(request.headers);
		headers.delete("if-none-match");
		headers.delete("if-modified-since");
		return withPreview(new Request(request, { headers }), url);
	},
};
