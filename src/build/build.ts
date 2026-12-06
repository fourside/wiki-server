import { existsSync } from "node:fs";
import { cp, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Config } from "../config.ts";
import { readWikiFile } from "../core/scan.ts";
import {
  allDirs,
  diagnostics,
  dirTree,
  linkResolver,
  loadWiki,
  outPathFor,
  publishedAttachments,
  type Wiki,
} from "../core/wiki.ts";
import { writeSearchIndex } from "../search/pagefind.ts";
import { copyFonts } from "./fonts.ts";
import { articlePage, dirPage, indexPage, searchPage, wikiTopPage } from "./html.ts";

const ASSETS_DIR = path.join(import.meta.dirname, "../../assets");
const MARKER = ".wiki-viewer-output";

export interface Logger {
  info(msg: string): void;
  warn(msg: string): void;
}

type OutputFile =
  | {
      readonly kind: "page";
      readonly href: string;
      readonly html: string;
      readonly searchable: boolean;
    }
  | {
      readonly kind: "attachment";
      readonly href: string;
      readonly wiki: Wiki;
      readonly rel: string;
    };

const page = (href: string, html: string, searchable = false): OutputFile => ({
  kind: "page",
  href,
  html,
  searchable,
});

function planSite(wikis: readonly Wiki[]): OutputFile[] {
  const files: OutputFile[] = [page("/", indexPage(wikis)), page("/search/", searchPage(wikis))];
  for (const wiki of wikis) {
    const root = dirTree(wiki);
    for (const dir of allDirs(root)) {
      files.push(page(dir.href, dir.rel ? dirPage(wiki, dir) : wikiTopPage(wiki, root)));
    }
    const linksFrom = linkResolver(wiki);
    for (const a of wiki.articles) {
      files.push(page(a.href, articlePage(wiki, a, linksFrom(a)), wiki.config.search));
    }
    for (const att of publishedAttachments(wiki)) {
      files.push({ kind: "attachment", href: att.href, wiki, rel: att.rel });
    }
  }
  return files;
}

export async function build(cfg: Config, log: Logger, verbose = false): Promise<string> {
  const started = Date.now();
  const wikis: Wiki[] = [];
  for (const wc of cfg.wikis) {
    const wiki = await loadWiki(wc);
    wikis.push(wiki);
    report(wiki, log, verbose);
  }
  const files = planSite(wikis);

  const { outputDir } = cfg;
  if (existsSync(outputDir)) {
    const entries = await readdir(outputDir);
    if (entries.length && !entries.includes(MARKER)) {
      throw new Error(
        `outputDir ${outputDir} is not empty and was not created by wiki-viewer; refusing`,
      );
    }
  }
  await mkdir(outputDir, { recursive: true });
  await writeFile(path.join(outputDir, MARKER), "Managed by wiki-viewer; safe to delete.\n");
  const site = path.join(outputDir, "site");
  const staging = path.join(outputDir, ".staging");
  const old = path.join(outputDir, ".old");
  await rm(staging, { recursive: true, force: true });

  try {
    await cp(ASSETS_DIR, path.join(staging, "assets"), { recursive: true });
    await copyFonts(staging);
    for (const f of files) {
      const abs = path.join(staging, outPathFor(f.href));
      if (!abs.startsWith(staging + path.sep)) {
        throw new Error(`refusing to write outside output: ${f.href}`);
      }
      await mkdir(path.dirname(abs), { recursive: true });
      const data = f.kind === "page" ? f.html : await readWikiFile(f.wiki.config, f.rel);
      await writeFile(abs, data, { flag: "wx" });
    }
    const searchDocs = files.flatMap((f) =>
      f.kind === "page" && f.searchable ? [{ url: f.href, html: f.html }] : [],
    );
    if (searchDocs.length) await writeSearchIndex(searchDocs, staging);

    await rm(old, { recursive: true, force: true });
    if (existsSync(site)) await rename(site, old);
    await rename(staging, site);
    await rm(old, { recursive: true, force: true });
  } catch (e) {
    await rm(staging, { recursive: true, force: true });
    throw e;
  }
  log.info(`build done in ${Date.now() - started} ms (${site})`);
  return site;
}

function report(wiki: Wiki, log: Logger, verbose: boolean): void {
  const id = wiki.config.id;
  const diags = diagnostics(wiki);
  log.info(
    `[${id}] ${wiki.articles.length} articles, ${publishedAttachments(wiki).length} attachments, ` +
      `${wiki.skipped.length} files not published, ${diags.length} warnings`,
  );
  const shown = verbose ? diags : diags.slice(0, 30);
  for (const d of shown) log.warn(`[${id}] ${d.file}: ${d.kind}: ${d.detail}`);
  if (shown.length < diags.length) log.warn(`[${id}] ... more with --verbose`);
  if (verbose)
    for (const s of wiki.skipped) log.info(`[${id}] not published: ${s.rel} (${s.reason})`);
}
