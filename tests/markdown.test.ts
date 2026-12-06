import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { type LinkTo, parseMarkdown, renderDocument, slugify } from "../src/core/markdown.ts";

const fakeLinkTo: LinkTo = (ref) =>
  ref.target === "missing"
    ? { status: "missing" }
    : {
        status: "ok",
        kind: ref.target.endsWith(".png") ? "attachment" : "article",
        rel: ref.target,
        href: `/x/${encodeURIComponent(ref.target)}`,
      };
const render = (src: string) => renderDocument(parseMarkdown(src), fakeLinkTo);
const links = (src: string) => parseMarkdown(src).links;

describe("parseMarkdown", () => {
  test("lists every wikilink, local link and local image as a reference, decoded and split at the anchor", () => {
    assert.deepEqual(
      links(
        "[[Page#Sec|表示]] ![[pic.png]] [a](dir/My%20Note.md#%E6%89%8B%E9%A0%86) ![i](img/x.png)",
      ),
      [
        { target: "Page", anchor: "Sec", syntax: "wikilink" },
        { target: "pic.png", anchor: "", syntax: "wikilink" },
        { target: "dir/My Note.md", anchor: "手順", syntax: "markdown" },
        { target: "img/x.png", anchor: "", syntax: "markdown" },
      ],
    );
  });

  test("does not treat external URLs or in-page anchors as references", () => {
    assert.deepEqual(links("[e](https://e.com) ![i](https://e.com/i.png) [h](#top)"), []);
  });

  test("accepts the escaped alias separator Obsidian uses inside tables", () => {
    assert.deepEqual(links("| a |\n| - |\n| [[Page\\|Alias]] |"), [
      { target: "Page", anchor: "", syntax: "wikilink" },
    ]);
  });

  test("tells whether the document starts with a level-1 heading", () => {
    assert.equal(parseMarkdown("# T\n\nbody").startsWithH1, true);
    assert.equal(parseMarkdown("body\n\n# T").startsWithH1, false);
  });
});

describe("renderDocument", () => {
  test("renders resolved references as links or images and unresolved ones as marked text", () => {
    const out = render("[[Page|表示]] [[Page#Sec]] ![[pic.png]] [[missing]] [m](missing)");
    assert.match(out, /<a href="\/x\/Page">表示<\/a>/);
    assert.match(out, />Page › Sec<\/a>/);
    assert.match(out, /<img src="\/x\/pic.png" alt="pic.png"/);
    assert.match(out, /<span class="unresolved"[^>]*>missing<\/span>/);
    assert.match(out, /<a class="unresolved">m<\/a>/);
  });

  test("never emits raw HTML from the source", () => {
    const out = render(
      '<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\na <b onclick="x">b</b>',
    );
    assert.doesNotMatch(out, /<script|<img|<b /);
    assert.match(out, /&lt;script&gt;/);
  });

  test("escapes wikilink targets and labels", () => {
    assert.doesNotMatch(render('[[<img src=x onerror=alert(1)>|"><script>]]'), /<script|<img/);
  });

  test("makes only http, https and mailto URLs clickable", () => {
    for (const href of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "vbscript:x",
      "data:text/html,x",
      "obsidian://x",
      "file:///etc/passwd",
    ]) {
      assert.doesNotMatch(render(`[x](${href})`), /href=/, href);
    }
    assert.match(
      render("[x](https://e.com)"),
      /<a href="https:\/\/e.com" class="external" rel="noopener noreferrer nofollow">/,
    );
  });

  test("never loads external images", () => {
    const out = render("![t](https://e.com/t.png) ![u](//e.com/u.png)");
    assert.doesNotMatch(out, /<img/);
    assert.match(out, /\[画像: t\]/);
  });

  test("gives every heading a unique id", () => {
    assert.deepEqual(
      [...render("# タイトル\n## 手順\n## 手順\n").matchAll(/id="([^"]+)"/g)].map((m) => m[1]),
      ["タイトル", "手順", "手順-1"],
    );
  });
});

describe("slugify", () => {
  test("keeps letters of any script, joins words with hyphens and never returns an empty slug", () => {
    assert.equal(slugify("Install Steps"), "install-steps");
    assert.equal(slugify("手順 (概要)"), "手順-概要");
    assert.equal(slugify("!!!"), "section");
  });
});
