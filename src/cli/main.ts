#!/usr/bin/env node
import { parseArgs } from "node:util";
import { build, type Logger } from "../build/build.ts";
import { type Config, ConfigError, loadConfig } from "../config.ts";
import { createViewerServer } from "../server/server.ts";
import { watchDirectories } from "./watch.ts";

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
  watchDirectories(
    cfg.wikis.map((w) => w.root),
    REBUILD_DEBOUNCE_MS,
    rebuildAfterPrevious,
    (e) => log.warn(`watch error: ${e.message}`),
  );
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
