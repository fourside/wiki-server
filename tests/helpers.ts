import { createHash } from "node:crypto";
import { cp, mkdtemp, readdir, readFile, readlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { parseConfig } from "../src/config.ts";

export const FIXTURES = path.join(import.meta.dirname, "fixtures", "wikis");

export async function tempWikis(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "wiki-viewer-test-"));
  await cp(FIXTURES, path.join(dir, "wikis"), { recursive: true, verbatimSymlinks: true });
  return dir;
}

export function fixtureConfig(base: string, port = 8080) {
  return parseConfig(
    {
      server: { port },
      outputDir: "./out",
      wikis: [
        {
          id: "alpha",
          title: "Alpha Wiki",
          path: "./wikis/alpha",
          include: ["**/*.md"],
          exclude: ["private/**", "raw/**"],
          attachments: ["attachments/**", "private/**"],
          search: true,
        },
        {
          id: "beta",
          title: "Beta <Wiki>",
          path: "./wikis/beta",
          include: ["**/*.md"],
          search: true,
        },
        { id: "gamma", title: "Gamma", path: "./wikis/gamma", include: ["**/*.md"] },
      ],
    },
    path.join(base, "config.yaml"),
  );
}

export const silentLog = () => {
  const lines: string[] = [];
  return {
    lines,
    info: (m: string) => lines.push(m),
    warn: (m: string) => lines.push(`warn ${m}`),
  };
};

export async function listFiles(dir: string, base = dir): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await listFiles(p, base)));
    else out.push(path.relative(base, p));
  }
  return out.toSorted();
}

export async function allOutputText(dir: string): Promise<string> {
  let text = "";
  for (const f of await listFiles(dir)) {
    let b = await readFile(path.join(dir, f));
    try {
      b = gunzipSync(b);
    } catch {}
    text += `${f}\n${b.toString("utf8")}\n`;
  }
  return text;
}

export async function hashTree(dir: string): Promise<string> {
  const h = createHash("sha256");
  const walk = async (d: string) => {
    const entries = (await readdir(d, { withFileTypes: true })).toSorted((a, b) =>
      a.name < b.name ? -1 : 1,
    );
    for (const e of entries) {
      const p = path.join(d, e.name);
      h.update(path.relative(dir, p));
      if (e.isSymbolicLink()) h.update(`->${await readlink(p)}`);
      else if (e.isDirectory()) await walk(p);
      else h.update(await readFile(p));
    }
  };
  await walk(dir);
  return h.digest("hex");
}
