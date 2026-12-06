import assert from "node:assert/strict";
import { mkdir, readdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { build } from "./build.ts";
import {
  allOutputText,
  fixtureConfig,
  hashTree,
  listFiles,
  silentLog,
  tempWikis,
} from "../../testing/helpers.ts";

let base: string;
let site: string;
let files: string[];
let text: string;
let log: ReturnType<typeof silentLog>;
let hashBefore: string;

const SECRETS = [
  "TOPSECRET-PRIVATE-MARKER",
  "RAW-SOURCE-MARKER",
  "OBSIDIAN-CONFIG-MARKER",
  "DOTENV-SECRET-MARKER",
  "OUTSIDE-MARKER",
  "HASH-NAME-MARKER",
];

before(async () => {
  base = await tempWikis();
  await mkdir(path.join(base, "outside"));
  await writeFile(path.join(base, "outside", "secret.md"), "# Outside\n\nOUTSIDE-MARKER\n");
  await writeFile(path.join(base, "outside", "pic.png"), "OUTSIDE-MARKER");
  await symlink(path.join(base, "outside", "secret.md"), path.join(base, "wikis/alpha/linked.md"));
  await symlink(path.join(base, "outside"), path.join(base, "wikis/alpha/linkdir"));
  await symlink(
    path.join(base, "outside", "pic.png"),
    path.join(base, "wikis/alpha/attachments/linked.png"),
  );
  await writeFile(
    path.join(base, "wikis/alpha/symlink-refs.md"),
    "[[linked]] [[linkdir/secret]] ![[linked.png]] ![x](attachments/linked.png)\n",
  );
  hashBefore = await hashTree(path.join(base, "wikis"));
  log = silentLog();
  site = await build(fixtureConfig(base), log, true);
  files = await listFiles(site);
  text = await allOutputText(site);
});

after(async () => {
  await rm(base, { recursive: true, force: true });
});

const htmlFiles = () => files.filter((f) => f.endsWith(".html"));
const read = (rel: string) => readFile(path.join(site, rel), "utf8");

describe("build", () => {
  test("never modifies the wiki sources", async () => {
    assert.equal(await hashTree(path.join(base, "wikis")), hashBefore);
  });

  test("generates a page for every wiki, directory and article, and copies referenced images", () => {
    for (const f of [
      "index.html",
      "search/index.html",
      "w/alpha/index.html",
      "w/alpha/a/index.html",
      "w/alpha/a/Getting Started.html",
      "w/alpha/a/guides/設定 ガイド.html",
      "w/alpha/d/guides/index.html",
      "w/beta/a/Note.html",
      "w/beta/a/寿司とラーメン.html",
      "w/gamma/a/hidden.html",
      "w/alpha/f/attachments/diagram.png",
    ]) {
      assert.ok(files.includes(f), f);
    }
  });

  test("bundles every font file its stylesheets refer to, with the font license", async () => {
    const stylesheets = files.filter((f) => /^assets\/fonts\/.+\.css$/.test(f));
    assert.ok(stylesheets.length > 0);
    for (const css of stylesheets) {
      const dir = path.posix.dirname(css);
      const urls = [...(await read(css)).matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]!);
      assert.ok(urls.length > 0, css);
      for (const url of urls) assert.ok(files.includes(path.posix.join(dir, url)), url);
      assert.ok(files.includes(`${dir}/LICENSE`), `${dir}/LICENSE`);
    }
  });

  test("never outputs excluded, hidden, symlinked, unreferenced or active-content files", () => {
    for (const s of SECRETS) assert.ok(!text.includes(s), s);
    for (const f of files) {
      assert.doesNotMatch(
        f,
        /private|raw\/|\.obsidian|\.env|evil\.svg|unreferenced|linked|linkdir|C#/,
        f,
      );
    }
  });

  test("indexes only wikis with search enabled", async () => {
    const index = await allOutputText(path.join(site, "pagefind"));
    assert.ok(index.includes("寿司"));
    assert.ok(!index.includes("zebrafishunique"));
  });

  test("keeps each wiki's articles and links separate even when names collide", async () => {
    const beta = await read("w/beta/a/Note.html");
    assert.match(beta, /Beta Note/);
    assert.match(beta, /<span class="unresolved"[^>]*>Getting Started<\/span>/);
    assert.doesNotMatch(beta, /\/w\/alpha\//);
    assert.match(await read("w/alpha/a/notes/Note.html"), /The notes copy/);
  });

  test("reports unresolved links, ambiguous links and invalid frontmatter without failing", () => {
    const warns = log.lines.filter((l) => l.startsWith("warn"));
    assert.ok(warns.some((l) => l.includes("index.md: ambiguous: Note")));
    assert.ok(warns.some((l) => l.includes("index.md: unresolved: Missing Page")));
    assert.ok(warns.some((l) => l.includes("notes/broken-frontmatter.md: invalid frontmatter")));
  });

  test("reports in verbose mode every file it does not publish, with the reason", () => {
    const notPublished = log.lines.filter((l) => l.includes("not published:"));
    assert.ok(notPublished.some((l) => l.includes("weird/C# notes?.md (name contains # or ?)")));
    assert.ok(notPublished.some((l) => l.includes("linked.md (symlink)")));
    assert.ok(notPublished.some((l) => l.includes("private/secret.md (not allowed)")));
  });

  test("never writes the content of unpublished files to the log", () => {
    for (const s of SECRETS) assert.ok(!log.lines.join("\n").includes(s), s);
  });

  test("escapes titles and file names in generated pages", async () => {
    const html = await read("w/alpha/a/weird/& <script>x 100%;@=+$,.html");
    assert.doesNotMatch(html, /<script>alert|<img src=x/);
    assert.match(html, /&#60;script&#62;alert/);
    assert.match(await read("index.html"), /Beta &#60;Wiki&#62;/);
  });

  test("generates pages that load no resources from other origins", async () => {
    for (const f of htmlFiles()) {
      const html = await read(f);
      assert.doesNotMatch(html, /<(img|script|iframe)[^>]+src="(https?:)?\/\//i, f);
      assert.doesNotMatch(html, /<link[^>]+href="(https?:)?\/\//i, f);
    }
  });

  test("reflects deleted, renamed and newly excluded articles on rebuild", async () => {
    const wiki = path.join(base, "wikis/alpha");
    await rm(path.join(wiki, "notes/Note.md"));
    await rename(path.join(wiki, "guides/設定 ガイド.md"), path.join(wiki, "guides/renamed.md"));
    await rename(
      path.join(wiki, "Getting Started.md"),
      path.join(wiki, "private/Getting Started.md"),
    );
    const next = await build(fixtureConfig(base), silentLog());
    const nextFiles = await listFiles(next);
    assert.ok(nextFiles.includes("w/alpha/a/guides/renamed.html"));
    for (const gone of [
      "w/alpha/a/notes/Note.html",
      "w/alpha/a/guides/設定 ガイド.html",
      "w/alpha/a/Getting Started.html",
    ]) {
      assert.ok(!nextFiles.includes(gone), gone);
    }
    assert.ok(!(await allOutputText(next)).includes("Duplicate heading to test"));
  });

  test("refuses to use a non-empty directory it did not create, leaving it untouched", async () => {
    const foreign = path.join(base, "foreign");
    await mkdir(foreign);
    await writeFile(path.join(foreign, "keep.txt"), "important");
    await assert.rejects(
      build({ ...fixtureConfig(base), outputDir: foreign }, silentLog()),
      /refusing/,
    );
    assert.deepEqual(await readdir(foreign), ["keep.txt"]);
  });
});
