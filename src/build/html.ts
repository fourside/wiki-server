import { type LinkTo, renderDocument } from "../core/markdown.ts";
import { FONT_STYLESHEETS } from "./fonts.ts";
import { type Article, type DirNode, dirHref, type Wiki } from "../core/wiki.ts";

class TrustedHtml {
  readonly value: string;
  constructor(value: string) {
    this.value = value;
  }
}

type Value = string | number | TrustedHtml | readonly Value[];

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function toHtml(v: Value): string {
  if (v instanceof TrustedHtml) return v.value;
  if (Array.isArray(v)) return v.map(toHtml).join("");
  return escapeHtml(String(v));
}

function html(strings: TemplateStringsArray, ...values: Value[]): TrustedHtml {
  return new TrustedHtml(strings.reduce((out, s, i) => out + toHtml(values[i - 1]!) + s));
}

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleString("ja-JP", { dateStyle: "short", timeStyle: "short" });

function page(
  title: string,
  body: TrustedHtml,
  wiki: Wiki | undefined,
  scripts: readonly string[],
): string {
  const searchHref = wiki?.config.search ? `/search/?wiki=${wiki.config.id}` : "/search/";
  return `<!doctype html>\n${toHtml(html`<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<title>${title}</title>
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
${FONT_STYLESHEETS.map((href) => html`<link rel="stylesheet" href="${href}">`)}
<link rel="stylesheet" href="/assets/style.css">
${scripts.map((src) => html`<script type="module" src="${src}"></script>`)}
</head>
<body>
<header class="site">
<nav><a href="/">Wikis</a>${wiki ? html`<span class="sep">/</span><a href="${dirHref(wiki.config.id, "")}">${wiki.config.title}</a>` : ""}</nav>
<a href="${searchHref}">検索</a>
</header>
<main>
${body}
</main>
</body>
</html>`)}\n`;
}

function breadcrumb(wiki: Wiki, rel: string): TrustedHtml {
  const parts = rel ? rel.split("/") : [];
  return html`<nav class="breadcrumb"><a href="${dirHref(wiki.config.id, "")}">${wiki.config.title}</a>${parts.map(
    (name, i) =>
      html`<span class="sep">/</span><a href="${dirHref(wiki.config.id, parts.slice(0, i + 1).join("/"))}">${name}</a>`,
  )}</nav>`;
}

function listing(dir: DirNode): TrustedHtml {
  return html`<ul class="listing">
${dir.dirs.map((d) => html`<li class="dir"><a href="${d.href}">${d.name}/</a></li>\n`)}
${dir.articles.map((a) => html`<li><a href="${a.href}">${a.title}</a></li>\n`)}
</ul>`;
}

export function indexPage(wikis: readonly Wiki[]): string {
  return page(
    "Wikis",
    html`<h1>Wikis</h1>
<ul class="listing">
${wikis.map((w) => html`<li><a href="${dirHref(w.config.id, "")}">${w.config.title}</a> <span class="muted">${w.articles.length} 記事</span></li>\n`)}
</ul>`,
    undefined,
    [],
  );
}

export function wikiTopPage(wiki: Wiki, root: DirNode): string {
  const recent = wiki.articles.toSorted((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 20);
  return page(
    wiki.config.title,
    html`<h1>${wiki.config.title}</h1>
${listing(root)}
<h2>最近更新された記事</h2>
<p class="muted">ファイルの更新日時順</p>
<ul class="recent">
${recent.map((a) => html`<li><a href="${a.href}">${a.title}</a> <span class="muted">${a.rel} · ${fmtDate(a.mtimeMs)}</span></li>\n`)}
</ul>`,
    wiki,
    [],
  );
}

export function dirPage(wiki: Wiki, dir: DirNode): string {
  return page(
    `${dir.name} - ${wiki.config.title}`,
    html`${breadcrumb(wiki, dir.rel)}<h1>${dir.name}/</h1>${listing(dir)}`,
    wiki,
    [],
  );
}

export function articlePage(wiki: Wiki, a: Article, linkTo: LinkTo): string {
  const dir = a.rel.includes("/") ? a.rel.slice(0, a.rel.lastIndexOf("/")) : "";
  return page(
    `${a.title} - ${wiki.config.title}`,
    html`${breadcrumb(wiki, dir)}
<article data-pagefind-body data-pagefind-filter="wiki:${wiki.config.id}">
${a.doc.startsWithH1 ? "" : html`<h1>${a.title}</h1>`}
<p class="muted" data-pagefind-ignore>${a.rel} · ${fmtDate(a.mtimeMs)}</p>
${new TrustedHtml(renderDocument(a.doc, linkTo))}
</article>`,
    wiki,
    [],
  );
}

export function searchPage(wikis: readonly Wiki[]): string {
  const searchable = wikis.filter((w) => w.config.search);
  if (!searchable.length)
    return page("検索", html`<h1>検索</h1><p>検索が有効な Wiki はありません。</p>`, undefined, []);
  return page(
    "検索",
    html`<h1>検索</h1>
<form class="search" role="search">
<input type="search" name="q" placeholder="キーワード" autocomplete="off" enterkeyhint="search" aria-label="検索キーワード">
<fieldset><legend>対象</legend>
${searchable.map((w) => html`<label><input type="checkbox" name="wiki" value="${w.config.id}" data-title="${w.config.title}" checked> ${w.config.title}</label>\n`)}
</fieldset>
</form>
<p class="status muted" aria-live="polite"></p>
<ol class="results"></ol>`,
    undefined,
    ["/assets/search.js"],
  );
}
