import assert from "node:assert/strict";
import path from "node:path";
import { describe, test } from "node:test";
import { ConfigError, parseConfig } from "./config.ts";
import { FIXTURES } from "../testing/helpers.ts";

const wiki = (over: object = {}) => ({
  id: "a",
  title: "A",
  path: "./wikis/alpha",
  include: ["**/*.md"],
  ...over,
});
const cfg = (over: object) =>
  parseConfig(
    { outputDir: "/tmp/wiki-viewer-cfg-test", wikis: [wiki()], ...over },
    path.join(path.dirname(FIXTURES), "c.yaml"),
  );

describe("parseConfig", () => {
  test("defaults to listening on localhost only, with search and attachments disabled", () => {
    const c = cfg({});
    assert.equal(c.server.host, "127.0.0.1");
    assert.equal(c.wikis[0]!.search, false);
    assert.deepEqual(c.wikis[0]!.attachments, []);
  });

  test("accepts only URL-safe, unique wiki ids", () => {
    assert.throws(() => cfg({ wikis: [wiki({ id: "../x" })] }), ConfigError);
    assert.throws(() => cfg({ wikis: [wiki({ id: "A" })] }), ConfigError);
    assert.throws(() => cfg({ wikis: [wiki(), wiki()] }), /duplicate/);
  });

  test("rejects unknown keys so that a typo cannot silently disable a setting", () => {
    assert.throws(() => cfg({ wikis: [wiki({ exlude: ["private/**"] })] }), ConfigError);
  });

  test("rejects a wiki path that does not exist", () => {
    assert.throws(() => cfg({ wikis: [wiki({ path: "./nope" })] }), /does not exist/);
  });

  test("rejects an output directory inside, equal to or containing a wiki", () => {
    assert.throws(() => cfg({ outputDir: "./wikis/alpha/dist" }), /overlaps/);
    assert.throws(() => cfg({ outputDir: "./wikis/alpha" }), /overlaps/);
    assert.throws(() => cfg({ outputDir: "./wikis" }), /overlaps/);
  });
});
