import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

const glob = z.string().min(1);

const wikiSchema = z.strictObject({
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{0,62}$/, "id must be lowercase letters, digits and '-' (max 63)"),
  title: z.string().min(1).max(200),
  path: z.string().min(1),
  include: z.array(glob).min(1),
  exclude: z.array(glob).default([]),
  attachments: z.array(glob).default([]),
  search: z.boolean().default(false),
});

const configSchema = z.strictObject({
  server: z
    .strictObject({
      host: z.string().default("127.0.0.1"),
      port: z.number().int().min(1).max(65535).default(8080),
      allowedHosts: z.array(z.string().min(1)).default([]),
    })
    .default({ host: "127.0.0.1", port: 8080, allowedHosts: [] }),
  outputDir: z.string().min(1),
  watchPolling: z.boolean().default(false),
  wikis: z.array(wikiSchema).min(1),
});

export type WikiConfig = z.infer<typeof wikiSchema> & { root: string };
export type Config = Omit<z.infer<typeof configSchema>, "wikis"> & { wikis: WikiConfig[] };

export class ConfigError extends Error {}

function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function realpathAllowingMissingTail(p: string): string {
  const missing: string[] = [];
  let cur = p;
  for (;;) {
    try {
      return path.join(realpathSync(cur), ...missing.toReversed());
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return p;
      missing.push(path.basename(cur));
      cur = parent;
    }
  }
}

export function parseConfig(raw: unknown, configPath: string): Config {
  const result = configSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new ConfigError(`invalid config ${configPath}:\n${issues}`);
  }
  const cfg = result.data;
  const baseDir = path.dirname(configPath);

  const ids = new Set<string>();
  const wikis: WikiConfig[] = cfg.wikis.map((w) => {
    if (ids.has(w.id)) throw new ConfigError(`duplicate wiki id: ${w.id}`);
    ids.add(w.id);
    let root: string;
    try {
      root = realpathSync(path.resolve(baseDir, w.path));
    } catch {
      throw new ConfigError(`wiki ${w.id}: path does not exist: ${w.path}`);
    }
    return { ...w, root };
  });

  const outputDir = realpathAllowingMissingTail(path.resolve(baseDir, cfg.outputDir));
  for (const w of wikis) {
    if (isInside(outputDir, w.root) || isInside(w.root, outputDir)) {
      throw new ConfigError(`outputDir ${outputDir} overlaps wiki ${w.id} (${w.root})`);
    }
  }

  return { ...cfg, outputDir, wikis };
}

export function loadConfig(configPath: string): Config {
  const abs = path.resolve(configPath);
  let text: string;
  try {
    text = readFileSync(abs, "utf8");
  } catch {
    throw new ConfigError(`cannot read config: ${abs}`);
  }
  return parseConfig(parseYaml(text, { maxAliasCount: 100 }), abs);
}
