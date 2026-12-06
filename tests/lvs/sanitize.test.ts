import { describe, expect, it } from "vitest";
import { parseManifestText } from "../../src/lib/lvs/loader";
import {
	SVG_NS,
	sanitizedItem,
	sanitizeSvgFragment,
	svgNodesToDom,
	svgNodesToString,
} from "../../src/lib/lvs/sanitize";
import { miniRaw } from "./helpers";

const clean = (s: string) => svgNodesToString(sanitizeSvgFragment(s).nodes);

describe("SVG fragment sanitizer", () => {
	it("keeps allowlisted geometry and paint", () => {
		const src =
			'<g transform="translate(10,2) scale(2)"><rect x="1" y="2" width="3" height="4" fill="currentColor" fill-opacity="0.13" stroke="#ff0000"/><path d="M0 0 L10 10 Z" stroke-dasharray="3 2"/><text x="1" y="2" font-size="9" text-anchor="middle">G &amp; S</text></g>';
		const r = sanitizeSvgFragment(src);
		expect(r.dropped).toEqual([]);
		expect(svgNodesToString(r.nodes)).toBe(
			'<g transform="translate(10,2) scale(2)"><rect x="1" y="2" width="3" height="4" fill="currentColor" fill-opacity="0.13" stroke="#ff0000"/><path d="M0 0 L10 10 Z" stroke-dasharray="3 2"/><text x="1" y="2" font-size="9" text-anchor="middle">G &amp; S</text></g>',
		);
	});

	const hostile: [string, string, RegExp][] = [
		["script element", '<script>alert(1)</script><rect width="1" height="1"/>', /<script>/],
		["script inside g", "<g><script>alert(1)</script></g>", /<script>/],
		[
			"foreignObject",
			'<foreignObject><div xmlns="http://www.w3.org/1999/xhtml" onclick="x()">hi</div></foreignObject>',
			/foreignObject/,
		],
		[
			"event handler",
			'<rect width="1" height="1" onload="alert(1)" onclick="alert(2)"/>',
			/event handler/,
		],
		["mixed-case handler", '<rect width="1" height="1" onMouseOver="alert(1)"/>', /event handler/],
		[
			"anchor with javascript href",
			'<a href="javascript:alert(1)"><rect width="1" height="1"/></a>',
			/<a>/,
		],
		["use with external href", '<use href="https://evil.example/x.svg#a"/>', /<use>/],
		[
			"xlink href",
			'<rect xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="https://evil.example/" width="1" height="1"/>',
			/xlink:href/,
		],
		["image", '<image href="https://evil.example/p.png" width="10" height="10"/>', /<image>/],
		[
			"url() paint",
			'<rect width="1" height="1" fill="url(https://evil.example/#g)"/>',
			/unsafe value in "fill"/,
		],
		[
			"entity-encoded url()",
			'<rect width="1" height="1" fill="u&#x72;l(#x)"/>',
			/unsafe value in "fill"/,
		],
		["css escape", '<rect width="1" height="1" fill="\\75 rl(x)"/>', /unsafe value in "fill"/],
		[
			"style attribute",
			'<rect width="1" height="1" style="fill:url(https://evil.example/)"/>',
			/attribute "style"/,
		],
		["style element", "<style>@import url(https://evil.example/a.css);</style>", /<style>/],
		[
			"animate set href",
			'<rect width="1" height="1"><set attributeName="href" to="javascript:alert(1)"/></rect>',
			/<set>/,
		],
		[
			"animate",
			'<rect width="1" height="1"><animate attributeName="x" values="javascript:alert(1)"/></rect>',
			/<animate>/,
		],
		[
			"iframe in xhtml ns",
			'<iframe xmlns="http://www.w3.org/1999/xhtml" src="https://evil.example/"/>',
			/<iframe>/,
		],
		[
			"svg-like element from other ns",
			'<x:rect xmlns:x="http://evil.example/ns" width="1"/>',
			/x:rect/,
		],
		["data uri in transform", '<g transform="data:text/html,1"/>', /unsafe value|invalid value/],
		["transform with non-transform function", '<g transform="url(#a)"/>', /unsafe value/],
		["expression()", '<rect width="expression(alert(1))" height="1"/>', /unsafe value/],
		["id and class", '<rect id="evil" class="x" width="1" height="1"/>', /attribute "id"/],
		["nested svg", '<svg onload="alert(1)"><rect/></svg>', /<svg>/],
	];
	for (const [name, src, note] of hostile) {
		it(`strips ${name}`, () => {
			const r = sanitizeSvgFragment(src);
			const out = svgNodesToString(r.nodes);
			expect(r.dropped.join("; ")).toMatch(note);
			expect(out).not.toMatch(
				/script|onload|onclick|onmouseover|href|url\(|javascript|foreignObject|style|iframe|expression|data:/i,
			);
		});
	}

	it("rejects doctype and entity declarations", () => {
		const r = sanitizeSvgFragment('<!DOCTYPE x [<!ENTITY a "aaaa">]><text>&a;</text>');
		expect(r.failed).toBe(true);
		expect(r.nodes).toEqual([]);
	});

	it("drops malformed XML entirely", () => {
		const r = sanitizeSvgFragment('<rect width="1"><g></rect>');
		expect(r.failed).toBe(true);
		expect(r.nodes).toEqual([]);
	});

	it("keeps escaped markup in text as text, never as elements", () => {
		const r = sanitizeSvgFragment("<text>&lt;script&gt;alert(1)&lt;/script&gt;</text>");
		expect(r.nodes).toEqual([
			{ tag: "text", attrs: [], children: [{ text: "<script>alert(1)</script>" }] },
		]);
		expect(svgNodesToString(r.nodes)).toBe("<text>&lt;script&gt;alert(1)&lt;/script&gt;</text>");
		const host = document.createElementNS(SVG_NS, "g");
		svgNodesToDom(r.nodes, host);
		expect(host.querySelector("script")).toBeNull();
		expect(host.textContent).toBe("<script>alert(1)</script>");
	});

	it("treats CDATA as text", () => {
		expect(clean("<text><![CDATA[<b>x</b>]]></text>")).toBe("<text>&lt;b&gt;x&lt;/b&gt;</text>");
	});

	it("drops comments and stray text", () => {
		const r = sanitizeSvgFragment("<!-- hi --><g>loose</g>");
		expect(svgNodesToString(r.nodes)).toBe("<g/>");
		expect(r.dropped.join()).toMatch(/text outside/);
	});

	it("rejects non-geometry characters in d and points", () => {
		expect(clean('<path d="M0 0 L1 1; alert(1)"/>')).toBe("<path/>");
		expect(clean('<polygon points="0,0 1,1 x"/>')).toBe("<polygon/>");
	});

	it("limits nesting depth", () => {
		const deep = `${"<g>".repeat(40)}<rect/>${"</g>".repeat(40)}`;
		const r = sanitizeSvgFragment(deep);
		expect(r.dropped.join()).toMatch(/nested too deeply/);
	});

	it("builds SVG-namespace DOM", () => {
		const host = document.createElementNS(SVG_NS, "g");
		svgNodesToDom(
			sanitizeSvgFragment('<rect width="2" height="3" fill="currentColor"/>').nodes,
			host,
		);
		const rect = host.firstElementChild as Element;
		expect(rect.namespaceURI).toBe(SVG_NS);
		expect(rect.getAttribute("fill")).toBe("currentColor");
	});
});

describe("manifest schematic sanitizing", () => {
	it("sanitizes items at load and reports warnings with locations", () => {
		const raw = miniRaw();
		const items = (raw.schematic as { items: Record<string, unknown>[] }).items;
		(items[3] as Record<string, unknown>).draw =
			'<rect width="1" height="1" onclick="x()"/><script>1</script>';
		(items[4] as Record<string, unknown>).hit = "<rect";
		const loaded = parseManifestText(JSON.stringify(raw));
		const w = loaded.issues.filter((i) => i.at.startsWith("schematic.items"));
		expect(w.map((i) => i.at)).toEqual(["schematic.items[3].draw", "schematic.items[4].hit"]);
		expect(w[1]?.message).toMatch(/fragment dropped/);
		const item = loaded.manifest.schematic?.items[3];
		expect(item?.draw).toBe('<rect width="1" height="1"/>');
		expect(item && svgNodesToString(sanitizedItem(item).draw)).toBe('<rect width="1" height="1"/>');
	});
});
