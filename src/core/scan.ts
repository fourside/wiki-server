import { constants } from "node:fs";
import { open, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import type { WikiConfig } from "../config.ts";

export const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif"]);

export const isHiddenName = (name: string) => name.startsWith(".");
const hasCharacterUnusableInUrlPath = (name: string) => /[#?]/.test(name);

interface SourceFile {
  readonly rel: string;
  readonly mtimeMs: number;
}

export interface Skipped {
  readonly rel: string;
  readonly reason: "symlink" | "name contains # or ?" | "not allowed" | "duplicate URL";
}

export interface ScanResult {
  articles: SourceFile[];
  attachments: SourceFile[];
  skipped: Skipped[];
}

const matchesAny = (rel: string, globs: string[]) =>
  globs.some((g) => path.posix.matchesGlob(rel, g));

export async function scanWiki(wiki: WikiConfig): Promise<ScanResult> {
  const result: ScanResult = { articles: [], attachments: [], skipped: [] };
  const allowed = (rel: string, globs: string[]) =>
    matchesAny(rel, globs) && !matchesAny(rel, wiki.exclude);

  async function walk(dirRel: string): Promise<void> {
    const entries = await readdir(path.join(wiki.root, dirRel), { withFileTypes: true });
    for (const e of entries) {
      const rel = dirRel ? `${dirRel}/${e.name}` : e.name;
      const ext = path.posix.extname(rel).toLowerCase();
      if (isHiddenName(e.name)) continue;
      if (e.isSymbolicLink()) result.skipped.push({ rel, reason: "symlink" });
      else if (hasCharacterUnusableInUrlPath(e.name)) {
        result.skipped.push({ rel, reason: "name contains # or ?" });
      } else if (e.isDirectory()) await walk(rel);
      else if (!e.isFile()) continue;
      else if (ext === ".md" && allowed(rel, wiki.include)) result.articles.push(await source(rel));
      else if (IMAGE_EXTENSIONS.has(ext) && allowed(rel, wiki.attachments)) {
        result.attachments.push(await source(rel));
      } else result.skipped.push({ rel, reason: "not allowed" });
    }
  }
  const source = async (rel: string) => ({
    rel,
    mtimeMs: (await stat(path.join(wiki.root, rel))).mtimeMs,
  });

  await walk("");
  return result;
}

export async function readWikiFile(wiki: WikiConfig, rel: string): Promise<Buffer> {
  const real = await realpath(path.join(wiki.root, rel));
  if (!real.startsWith(wiki.root + path.sep)) throw new Error(`outside wiki root: ${rel}`);
  const fh = await open(real, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return await fh.readFile();
  } finally {
    await fh.close();
  }
}
