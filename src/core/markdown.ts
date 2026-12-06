import MarkdownIt, { type StateCore, type StateInline, type Token } from "markdown-it";

export interface LinkRef {
  readonly target: string;
  readonly anchor: string;
  readonly syntax: "wikilink" | "markdown";
}

export type ResolvedLink =
  | { status: "ok"; kind: "article" | "attachment"; rel: string; href: string }
  | { status: "missing" | "ambiguous" };

export type LinkTo = (ref: LinkRef) => ResolvedLink;

export interface ParsedDocument {
  readonly tokens: readonly Token[];
  readonly links: readonly LinkRef[];
  readonly startsWithH1: boolean;
}

const SAFE_SCHEME = /^(https?|mailto):/i;
const ANY_SCHEME = /^([a-z][a-z0-9+.-]*:|\/\/)/i;

export function slugify(text: string): string {
  const s = text
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}\p{M}_-]/gu, "");
  return s || "section";
}

function wikilink(state: StateInline, silent: boolean): boolean {
  const src = state.src;
  const embed = src[state.pos] === "!";
  const start = state.pos + (embed ? 1 : 0);
  if (!src.startsWith("[[", start)) return false;
  const close = src.indexOf("]]", start + 2);
  const inner = close < 0 ? "" : src.slice(start + 2, close);
  if (!inner.trim() || inner.includes("\n") || inner.includes("[[")) return false;
  if (!silent) {
    const [ref = "", label] = inner.split(/\\?\|/, 2);
    const [target = "", anchor] = ref.split("#", 2).map((s) => s.trim());
    const token = state.push("wikilink", "", 0);
    token.content = label?.trim() || [target, anchor].filter(Boolean).join(" › ");
    token.info = embed ? "embed" : "";
    token.meta = { ref: { target, anchor: anchor ?? "", syntax: "wikilink" } satisfies LinkRef };
  }
  state.pos = close + 2;
  return true;
}

function headingIds(state: StateCore): void {
  const used = new Map<string, number>();
  state.tokens.forEach((t, i) => {
    if (t.type !== "heading_open") return;
    const text = (state.tokens[i + 1]?.children ?? []).map((c) => c.content).join("");
    const base = slugify(text);
    const n = used.get(base) ?? 0;
    used.set(base, n + 1);
    t.attrSet("id", n === 0 ? base : `${base}-${n}`);
  });
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function refFromHref(href: string): LinkRef {
  const [pathPart = "", anchor] = href.split("#", 2);
  return {
    target: decode(pathPart.split("?")[0]!),
    anchor: decode(anchor ?? ""),
    syntax: "markdown",
  };
}

function localUrlOf(t: Token): string | undefined {
  const url =
    t.type === "link_open" ? t.attrGet("href") : t.type === "image" ? t.attrGet("src") : null;
  const isLocal = typeof url === "string" && !ANY_SCHEME.test(url) && !url.startsWith("#");
  return isLocal ? url : undefined;
}

function collectLinks(state: StateCore): void {
  const links: LinkRef[] = (state.env as { links: LinkRef[] }).links;
  const visit = (tokens: Token[]) => {
    for (const t of tokens) {
      if (t.children) visit(t.children);
      const url = localUrlOf(t);
      if (url !== undefined) t.meta = { ref: refFromHref(url) };
      if (t.meta?.ref) links.push(t.meta.ref as LinkRef);
    }
  };
  visit(state.tokens);
}

const md = new MarkdownIt({ html: false, linkify: true, breaks: true });
md.inline.ruler.before("link", "wikilink", wikilink);
md.core.ruler.push("heading_ids", headingIds);
md.core.ruler.push("collect_links", collectLinks);

export function parseMarkdown(src: string): ParsedDocument {
  const env = { links: [] as LinkRef[] };
  const tokens = md.parse(src, env);
  const first = tokens[0];
  return {
    tokens,
    links: env.links,
    startsWithH1: first?.type === "heading_open" && first.tag === "h1",
  };
}

const esc = md.utils.escapeHtml;
const refOf = (t: Token) => t.meta?.ref as LinkRef | undefined;
const linkToOf = (env: unknown) => (env as { linkTo: LinkTo }).linkTo;
const unresolved = (label: string, status: "missing" | "ambiguous") =>
  `<span class="unresolved" title="${status === "ambiguous" ? "リンク先の候補が複数あります" : "リンク先が見つかりません"}">${label}</span>`;

md.renderer.rules.wikilink = (tokens, idx, _opts, env) => {
  const t = tokens[idx]!;
  const r = linkToOf(env)(refOf(t)!);
  if (r.status !== "ok") return unresolved(esc(t.content), r.status);
  if (t.info === "embed" && r.kind === "attachment") {
    return `<img src="${esc(r.href)}" alt="${esc(t.content)}" loading="lazy">`;
  }
  return `<a href="${esc(r.href)}">${esc(t.content)}</a>`;
};

function linkOpenAttributes(t: Token, linkTo: LinkTo): string {
  const ref = refOf(t);
  const href = String(t.attrGet("href") ?? "");
  if (ref) {
    const r = linkTo(ref);
    return r.status === "ok" ? `href="${esc(r.href)}"` : `class="unresolved"`;
  }
  if (SAFE_SCHEME.test(href)) {
    return `href="${esc(href)}" class="external" rel="noopener noreferrer nofollow"`;
  }
  if (href.startsWith("#")) return `href="${esc(href)}"`;
  return `class="unresolved"`;
}

md.renderer.rules.link_open = (tokens, idx, _opts, env) =>
  `<a ${linkOpenAttributes(tokens[idx]!, linkToOf(env))}>`;

md.renderer.rules.image = (tokens, idx, opts, env, self) => {
  const t = tokens[idx]!;
  const ref = refOf(t);
  const r = ref ? linkToOf(env)(ref) : undefined;
  const alt = esc(self.renderInlineAsText(t.children ?? [], opts, env));
  if (r?.status === "ok" && r.kind === "attachment") {
    return `<img src="${esc(r.href)}" alt="${alt}" loading="lazy">`;
  }
  return unresolved(`[画像: ${alt}]`, "missing");
};

export function renderDocument(doc: ParsedDocument, linkTo: LinkTo): string {
  return md.renderer.render([...doc.tokens], md.options, { linkTo });
}
