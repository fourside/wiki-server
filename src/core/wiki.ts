import path from "node:path";
import { parse as parseYaml } from "yaml";
import type { WikiConfig } from "../config.ts";
import {
  type LinkRef,
  type LinkTo,
  type ParsedDocument,
  parseMarkdown,
  type ResolvedLink,
  slugify,
} from "./markdown.ts";
import { createResolver } from "./resolve.ts";
import { IMAGE_EXTENSIONS, readWikiFile, type Skipped, scanWiki } from "./scan.ts";

type Frontmatter =
  | { readonly status: "absent" }
  | { readonly status: "invalid" }
  | { readonly status: "valid"; readonly title: string };

export interface Article {
  readonly rel: string;
  readonly href: string;
  readonly title: string;
  readonly mtimeMs: number;
  readonly doc: ParsedDocument;
  readonly frontmatter: Frontmatter["status"];
}

export interface Attachment {
  readonly rel: string;
  readonly href: string;
}

export interface Wiki {
  readonly config: WikiConfig;
  readonly articles: readonly Article[];
  readonly attachmentCandidates: readonly Attachment[];
  readonly skipped: readonly Skipped[];
}

export interface DirNode {
  readonly rel: string;
  readonly name: string;
  readonly href: string;
  readonly dirs: DirNode[];
  readonly articles: Article[];
}

export interface Diagnostic {
  readonly file: string;
  readonly kind: "unresolved" | "ambiguous" | "invalid frontmatter";
  readonly detail: string;
}

interface ResolvedRef {
  readonly from: Article;
  readonly ref: LinkRef;
  readonly to: ResolvedLink;
}

const urlPath = (p: string) => `/${encodeURI(p.normalize("NFC"))}`;
const parentDir = (rel: string) => (rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "");
const withoutMd = (rel: string) => rel.replace(/\.md$/i, "");
const articleHref = (id: string, rel: string) => urlPath(`w/${id}/a/${withoutMd(rel)}.html`);
const attachmentHref = (id: string, rel: string) => urlPath(`w/${id}/f/${rel}`);
export const dirHref = (id: string, rel: string) => urlPath(rel ? `w/${id}/d/${rel}/` : `w/${id}/`);
export const outPathFor = (href: string) => decodeURI(href).replace(/\/$/, "/index.html").slice(1);

function splitFrontmatter(src: string): { body: string; frontmatter: Frontmatter } {
  const text = src.replace(/^﻿/, "");
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!m) return { body: text, frontmatter: { status: "absent" } };
  const body = text.slice(m[0].length);
  try {
    const title = (parseYaml(m[1]!, { maxAliasCount: 50 }) as { title?: unknown } | null)?.title;
    return {
      body,
      frontmatter: { status: "valid", title: typeof title === "string" ? title.trim() : "" },
    };
  } catch {
    return { body, frontmatter: { status: "invalid" } };
  }
}

export async function loadWiki(config: WikiConfig): Promise<Wiki> {
  const { id } = config;
  const scan = await scanWiki(config);
  const skipped = [...scan.skipped];
  const articles: Article[] = [];
  const hrefs = new Set<string>();
  for (const f of scan.articles) {
    const href = articleHref(id, f.rel);
    if (hrefs.has(href)) {
      skipped.push({ rel: f.rel, reason: "duplicate URL" });
      continue;
    }
    hrefs.add(href);
    const { body, frontmatter } = splitFrontmatter(
      (await readWikiFile(config, f.rel)).toString("utf8"),
    );
    const titleFromFrontmatter = frontmatter.status === "valid" ? frontmatter.title : "";
    articles.push({
      rel: f.rel,
      href,
      title: titleFromFrontmatter || path.posix.basename(withoutMd(f.rel)),
      mtimeMs: f.mtimeMs,
      doc: parseMarkdown(body),
      frontmatter: frontmatter.status,
    });
  }
  const attachmentCandidates = scan.attachments.map((f) => ({
    rel: f.rel,
    href: attachmentHref(id, f.rel),
  }));
  return { config, articles, attachmentCandidates, skipped };
}

export function linkResolver(wiki: Wiki): (from: Article) => LinkTo {
  const findArticle = createResolver(wiki.articles, true);
  const findAttachment = createResolver(wiki.attachmentCandidates, false);
  return (from) => (ref) => {
    const anchor =
      ref.anchor && !ref.anchor.startsWith("^")
        ? `#${encodeURIComponent(slugify(ref.anchor))}`
        : "";
    if (!ref.target) {
      return { status: "ok", kind: "article", rel: from.rel, href: from.href + anchor };
    }
    const isImage = IMAGE_EXTENSIONS.has(path.posix.extname(ref.target).toLowerCase());
    const relativeFirst = ref.syntax === "markdown";
    const r = (isImage ? findAttachment : findArticle)(ref.target, from.rel, relativeFirst);
    if (r.status !== "ok") return { status: r.status };
    return isImage
      ? { status: "ok", kind: "attachment", rel: r.target.rel, href: r.target.href }
      : { status: "ok", kind: "article", rel: r.target.rel, href: r.target.href + anchor };
  };
}

function resolvedRefs(wiki: Wiki): ResolvedRef[] {
  const linksFrom = linkResolver(wiki);
  return wiki.articles.flatMap((from) => {
    const linkTo = linksFrom(from);
    return from.doc.links.map((ref) => ({ from, ref, to: linkTo(ref) }));
  });
}

export function publishedAttachments(wiki: Wiki): Attachment[] {
  const used = new Set(
    resolvedRefs(wiki).flatMap(({ to }) =>
      to.status === "ok" && to.kind === "attachment" ? [to.rel] : [],
    ),
  );
  return wiki.attachmentCandidates.filter((f) => used.has(f.rel));
}

export function diagnostics(wiki: Wiki): Diagnostic[] {
  const frontmatterIssues = wiki.articles
    .filter((a) => a.frontmatter === "invalid")
    .map((a) => ({ file: a.rel, kind: "invalid frontmatter" as const, detail: "ignored" }));
  const linkIssues = resolvedRefs(wiki).flatMap(({ from, ref, to }) =>
    to.status === "ok"
      ? []
      : [
          {
            file: from.rel,
            kind: to.status === "missing" ? ("unresolved" as const) : ("ambiguous" as const),
            detail: ref.target.slice(0, 120),
          },
        ],
  );
  return [...frontmatterIssues, ...linkIssues];
}

const cmpJa = (x: string, y: string) => x.localeCompare(y, "ja", { numeric: true });

export function dirTree(wiki: Wiki): DirNode {
  const { id } = wiki.config;
  const dirs = new Map<string, DirNode>();
  const getDir = (rel: string): DirNode => {
    const existing = dirs.get(rel);
    if (existing) return existing;
    const node = {
      rel,
      name: path.posix.basename(rel),
      href: dirHref(id, rel),
      dirs: [],
      articles: [],
    };
    dirs.set(rel, node);
    if (rel) getDir(parentDir(rel)).dirs.push(node);
    return node;
  };
  const root = getDir("");
  for (const a of wiki.articles) getDir(parentDir(a.rel)).articles.push(a);
  for (const d of dirs.values()) {
    d.dirs.sort((a, b) => cmpJa(a.name, b.name));
    d.articles.sort((a, b) => cmpJa(a.title, b.title));
  }
  return root;
}

export function allDirs(root: DirNode): DirNode[] {
  return [root, ...root.dirs.flatMap(allDirs)];
}
