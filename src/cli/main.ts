#!/usr/bin/env node
import path from "node:path";
import { parseArgs } from "node:util";
import { watch } from "chokidar";
import { build, type Logger } from "../build/build.ts";
import { type Config, ConfigError, loadConfig } from "../config.ts";
import { isHiddenName } from "../core/scan.ts";
import { createViewerServer } from "../server/server.ts";

const USAGE = `Usage:
  wiki-viewer build --config <file> [--verbose]
  wiki-viewer serve --config <file> [--watch] [--verbose]

serve always runs a fresh build first and only starts listening if it succeeds.`;

const ts = () => new Date().toTimeString().slice(0, 8);
const log: Logger = {
  info: (m) => console.log(`${ts()} ${m}`),
  warn: (m) => console.warn(`${ts()} warn ${m}`),
};

const REBUILD_DEBOUNCE_MS = 300;

function watchWikis(cfg: Config, onChange: () => void): void {
  const isInHiddenEntry = (p: string) =>
    cfg.wikis.some((w) => {
      const rel = path.relative(w.root, p);
      return !rel.startsWith("..") && rel.split(path.sep).some(isHiddenName);
    });
  let timer: NodeJS.Timeout | undefined;
  watch(
    cfg.wikis.map((w) => w.root),
    {
      ignoreInitial: true,
      followSymlinks: false,
      usePolling: cfg.watchPolling,
      ignored: isInHiddenEntry,
    },
  )
    .on("all", () => {
      clearTimeout(timer);
      timer = setTimeout(onChange, REBUILD_DEBOUNCE_MS);
    })
    .on("error", (e) => log.warn(`watch error: ${(e as Error).message}`));
}

async function serve(cfg: Config, watchMode: boolean, verbose: boolean): Promise<void> {
  const { server, showSite, showUnavailable } = createViewerServer(cfg, log.warn);
  showSite(await build(cfg, log, verbose));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject).listen(cfg.server.port, cfg.server.host, resolve);
  });
  log.info(`serving http://${cfg.server.host}:${cfg.server.port}/`);
  if (!watchMode) return;

  let rebuildQueue = Promise.resolve();
  const rebuildAfterPrevious = () => {
    rebuildQueue = rebuildQueue.then(async () => {
      try {
        showSite(await build(cfg, log, verbose));
      } catch (e) {
        showUnavailable();
        log.warn(
          `rebuild failed, serving 503 until the next successful build: ${(e as Error).message}`,
        );
      }
    });
  };
  watchWikis(cfg, rebuildAfterPrevious);
  log.info(`watching ${cfg.wikis.length} wiki(s) for changes`);
}

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      config: { type: "string", short: "c" },
      watch: { type: "boolean", default: false },
      verbose: { type: "boolean", short: "v", default: false },
    },
  });
  const command = positionals[0];
  if (!values.config || (command !== "build" && command !== "serve")) {
    console.log(USAGE);
    process.exitCode = 2;
    return;
  }
  const cfg = loadConfig(values.config);
  if (command === "build") await build(cfg, log, values.verbose);
  else await serve(cfg, values.watch, values.verbose);
}

main().catch((e) => {
  console.error(e instanceof ConfigError ? e.message : `error: ${(e as Error).stack ?? e}`);
  process.exit(1);
});
