import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { watchDirectories } from "../src/cli/watch.ts";

const DEBOUNCE_MS = 100;
const SETTLE_MS = 400;

let root: string;
let notifications: number;
let watcher: { close(): void };

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "wiki-viewer-watch-"));
  await mkdir(path.join(root, ".git"));
  notifications = 0;
  watcher = watchDirectories([root], DEBOUNCE_MS, () => notifications++, assert.fail);
});

afterEach(async () => {
  watcher.close();
  await rm(root, { recursive: true, force: true });
});

describe("watchDirectories", () => {
  test("notifies once after a burst of changes", async () => {
    for (const name of ["a.md", "b.md", "c.md"]) await writeFile(path.join(root, name), "x");
    await sleep(SETTLE_MS);
    assert.equal(notifications, 1);
  });

  test("notifies about changes in subdirectories created after watching started", async () => {
    await mkdir(path.join(root, "new/nested"), { recursive: true });
    await sleep(SETTLE_MS);
    notifications = 0;
    await writeFile(path.join(root, "new/nested/a.md"), "x");
    await sleep(SETTLE_MS);
    assert.equal(notifications, 1);
  });

  test("ignores changes inside hidden entries", async () => {
    await writeFile(path.join(root, ".git/HEAD"), "x");
    await writeFile(path.join(root, ".hidden.md"), "x");
    await sleep(SETTLE_MS);
    assert.equal(notifications, 0);
  });

  test("stops notifying once closed", async () => {
    watcher.close();
    await writeFile(path.join(root, "a.md"), "x");
    await sleep(SETTLE_MS);
    assert.equal(notifications, 0);
  });
});
