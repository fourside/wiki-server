import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createResolver } from "../src/core/resolve.ts";

const files = [
  { rel: "index.md" },
  { rel: "notes/Note.md" },
  { rel: "archive/Note.md" },
  { rel: "guides/設定 ガイド.md" },
  { rel: "a/b/Deep.md" },
];
const resolve = createResolver(files, true);
const ok = (i: number) => ({ status: "ok", target: files[i] });

describe("createResolver", () => {
  test("finds a file by its name regardless of letter case and Unicode normalization", () => {
    assert.deepEqual(resolve("設定 ガイド", "index.md", false), ok(3));
    assert.deepEqual(resolve("設定 ガイド".normalize("NFD"), "index.md", false), ok(3));
    assert.deepEqual(resolve("deep", "index.md", false), ok(4));
  });

  test("finds a file by its path from the wiki root", () => {
    assert.deepEqual(resolve("notes/Note", "index.md", false), ok(1));
  });

  test("reports a name shared by several files as ambiguous unless exactly one is in the linking file's directory", () => {
    assert.deepEqual(resolve("Note", "index.md", false), { status: "ambiguous" });
    assert.deepEqual(resolve("Note", "archive/Other.md", false), ok(2));
  });

  test("resolves relative to the linking file when asked to", () => {
    assert.deepEqual(resolve("../index.md", "guides/x.md", true), ok(0));
    assert.deepEqual(resolve("Deep.md", "a/b/x.md", true), ok(4));
  });

  test("never resolves a path that leaves the wiki root", () => {
    assert.equal(resolve("../../../etc/passwd", "index.md", true).status, "missing");
    assert.equal(resolve("../index", "index.md", false).status, "missing");
    assert.equal(resolve("/../index", "index.md", false).status, "missing");
  });
});
