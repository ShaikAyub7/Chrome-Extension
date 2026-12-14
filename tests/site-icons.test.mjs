import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { brands } from "../components/site-brands.js";
import { logoUrl, handleIconError } from "../components/site-icons.js";

globalThis.chrome = { runtime: { getURL: path => "chrome-extension://test/" + path } };

test("every bundled domain resolves to a local SVG with artwork", () => {
  for (const [domain, slug] of Object.entries(brands)) {
    const path = new URL(logoUrl(domain)).pathname;
    assert.equal(path, "/lib/simple-icons/" + slug + ".svg");
    const svg = readFileSync(new URL(".." + path, import.meta.url), "utf8");
    assert.match(svg, /<path d="[Mm]/);
  }
});

test("specific subdomains take priority and lookalikes use Chrome", () => {
  assert.match(logoUrl("MAIL.google.com"), /gmail\.svg/);
  assert.match(logoUrl("m.youtube.com"), /youtube\.svg/);
  const url = new URL(logoUrl("notyoutube.com"));
  assert.equal(url.pathname, "/_favicon/");
  assert.equal(url.searchParams.get("pageUrl"), "https://notyoutube.com/");
});

test("failed icons fall back to Chrome, then a local initial without retries", () => {
  const target = { tagName: "IMG", src: logoUrl("github.com") };
  handleIconError({target});
  assert.match(target.src, /_favicon/);
  handleIconError({target});
  const initial = target.src;
  assert.match(decodeURIComponent(initial), />G<\/text>/);
  handleIconError({target});
  assert.equal(target.src, initial);
});
