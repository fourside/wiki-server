import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import { parseConfig } from "../src/config.ts";
import { parseMarkdown } from "../src/core/markdown.ts";
import {
  type Article,
  diagnostics,
  dirTree,
  linkResolver,
  publishedAttachments,
  type Wiki,
} from "../src/core/wiki.ts";
import { FIXTURES } from "./helpers.ts";

const config = parseConfig(
  {
    outputDir: "/tmp/wiki-viewer-model-test",
    wikis: [{ id: "w", title: "W", path: "./wikis/alpha", include: ["**/*.md"] }],
  },
  path.join(path.dirname(FIXTURES), "c.yaml"),
).wikis[0]!;

const article = (
  rel: string,
  src: string,
  frontmatter: Article["frontmatter"] = "absent",
): Article => ({
  rel,
  href: `/a/${rel}`,
  title: rel,
  mtimeMs: 0,
  doc: parseMarkdown(src),
  frontmatter,
});

const wikiOf = (articles: Article[], attachmentRels: string[] = []): Wiki => ({
  config,
  articles,
  attachmentCandidates: attachmentRels.map((rel) => ({ rel, href: `/f/${rel}` })),
  skipped: [],
});

function resolveFirstLink(src: string, others: Article[], attachmentRels: string[] = []) {
  const from = article("index.md", src);
  const wiki = wikiOf([from, ...others], attachmentRels);
  return linkResolver(wiki)(from)(from.doc.links[0]!);
}

describe("linkResolver", () => {
  test("resolves a link to the article's URL with the heading as anchor", () => {
    assert.deepEqual(resolveFirstLink("[[Guide#Step One]]", [article("Guide.md", "")]), {
      status: "ok",
      kind: "article",
      rel: "Guide.md",
      href: "/a/Guide.md#step-one",
    });
  });

  test("resolves an image reference to an attachment candidate", () => {
    assert.deepEqual(resolveFirstLink("![[used.png]]", [], ["img/used.png"]), {
      status: "ok",
      kind: "attachment",
      rel: "img/used.png",
      href: "/f/img/used.png",
    });
  });

  test("resolves a heading-only link to the linking article itself", () => {
    assert.deepEqual(resolveFirstLink("[[#Top]]", []), {
      status: "ok",
      kind: "article",
      rel: "index.md",
      href: "/a/index.md#top",
    });
  });

  test("resolves Markdown links relative to the linking article", () => {
    const from = article("sub/Deep.md", "[up](../index.md)");
    const wiki = wikiOf([article("index.md", ""), from]);
    const r = linkResolver(wiki)(from)(from.doc.links[0]!);
    assert.equal(r.status === "ok" && r.rel, "index.md");
  });

  test("reports targets that do not exist or are not unique", () => {
    assert.deepEqual(resolveFirstLink("[[Nope]]", []), { status: "missing" });
    assert.deepEqual(
      resolveFirstLink("[[Note]]", [article("a/Note.md", ""), article("b/Note.md", "")]),
      {
        status: "ambiguous",
      },
    );
  });

  test("never resolves to an image that is not an attachment candidate", () => {
    assert.deepEqual(resolveFirstLink("![[secret.png]]", []), { status: "missing" });
  });
});

describe("publishedAttachments", () => {
  test("contains exactly the attachment candidates referenced by some article", () => {
    const wiki = wikiOf(
      [article("index.md", "![[used.png]] ![[used.png]]")],
      ["img/used.png", "img/unused.png"],
    );
    assert.deepEqual(
      publishedAttachments(wiki).map((a) => a.rel),
      ["img/used.png"],
    );
  });
});

describe("diagnostics", () => {
  test("reports every unresolved or ambiguous link with the file it appears in", () => {
    const wiki = wikiOf([
      article("index.md", "[[Note]] [[Nope]] [[Guide]]"),
      article("Guide.md", ""),
      article("a/Note.md", ""),
      article("b/Note.md", ""),
    ]);
    assert.deepEqual(
      diagnostics(wiki).map((d) => `${d.file} ${d.kind} ${d.detail}`),
      ["index.md ambiguous Note", "index.md unresolved Nope"],
    );
  });

  test("reports articles whose frontmatter is invalid", () => {
    const wiki = wikiOf([article("broken.md", "", "invalid"), article("fine.md", "", "valid")]);
    assert.deepEqual(
      diagnostics(wiki).map((d) => `${d.file} ${d.kind}`),
      ["broken.md invalid frontmatter"],
    );
  });
});

describe("dirTree", () => {
  test("groups the model's articles by directory, sorted by name", () => {
    const root = dirTree(
      wikiOf([
        article("index.md", ""),
        article("b/x.md", ""),
        article("a/y.md", ""),
        article("Guide.md", ""),
      ]),
    );
    assert.deepEqual(
      root.dirs.map((d) => d.name),
      ["a", "b"],
    );
    assert.deepEqual(
      root.articles.map((a) => a.rel),
      ["Guide.md", "index.md"],
    );
    assert.deepEqual(
      root.dirs[0]!.articles.map((a) => a.rel),
      ["a/y.md"],
    );
  });
});
