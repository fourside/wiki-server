import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import { after, before, describe, test } from "node:test";
import { build } from "../build/build.ts";
import { createViewerServer } from "./server.ts";
import { fixtureConfig, silentLog, tempWikis } from "../../testing/helpers.ts";

let base: string;
let viewer: ReturnType<typeof createViewerServer>;
let port: number;
let site: string;

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });

function get(pathname: string, opts: { host?: string; method?: string } = {}) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>(
    (resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path: pathname,
          method: opts.method ?? "GET",
          headers: { host: opts.host ?? `127.0.0.1:${port}` },
        },
        (res) => {
          let body = "";
          res.on("data", (c) => (body += c));
          res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body }));
        },
      );
      req.on("error", reject);
      req.end();
    },
  );
}

before(async () => {
  base = await tempWikis();
  port = await freePort();
  const cfg = fixtureConfig(base, port);
  cfg.server.allowedHosts = ["pc.example.ts.net"];
  viewer = createViewerServer(cfg, () => {});
  site = await build(cfg, silentLog());
  viewer.showSite(site);
  await new Promise<void>((r) => viewer.server.listen(port, "127.0.0.1", r));
});

after(async () => {
  viewer.server.closeAllConnections();
  await new Promise((r) => viewer.server.close(r));
  await rm(base, { recursive: true, force: true });
});

const hrefsIn = (html: string) =>
  [...html.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]!.replaceAll("&amp;", "&"));

describe("viewer server", () => {
  test("serves every page linked from an article, including names with non-ASCII and special characters", async () => {
    const index = await get("/w/alpha/a/index.html");
    assert.equal(index.status, 200);
    const internal = hrefsIn(index.body).filter((h) => h.startsWith("/"));
    assert.ok(
      internal.some((h) => h.includes("%E8%A8%AD%E5%AE%9A")),
      "Japanese name",
    );
    assert.ok(
      internal.some((h) => h.includes("weird/&")),
      "special characters",
    );
    for (const href of internal) assert.equal((await get(href.split("#")[0]!)).status, 200, href);
  });

  test("adds the security headers to every response", async () => {
    for (const r of [
      await get("/"),
      await get("/nope"),
      await get("/", { host: "evil.example" }),
    ]) {
      assert.match(String(r.headers["content-security-policy"]), /default-src 'none'/);
      assert.equal(r.headers["x-content-type-options"], "nosniff");
      assert.equal(r.headers["referrer-policy"], "no-referrer");
      assert.equal(r.headers["cache-control"], "no-store");
    }
  });

  test("lets browsers cache the fonts pages use, and nothing else", async () => {
    const page = await get("/");
    assert.equal(page.headers["cache-control"], "no-store");
    const stylesheet = [
      ...page.body.matchAll(/<link rel="stylesheet" href="([^"]+fonts[^"]+)"/g),
    ][0]![1]!;
    const css = await get(stylesheet);
    const fontUrl = new URL(/url\(([^)]+)\)/.exec(css.body)![1]!, `http://localhost${stylesheet}`)
      .pathname;
    const font = await get(fontUrl);
    assert.equal(font.status, 200);
    assert.match(String(font.headers["cache-control"]), /max-age=\d+/);
    assert.equal((await get(`${fontUrl}.missing`)).headers["cache-control"], "no-store");
  });

  test("serves nothing outside the built site: no traversal, unpublished files or directory listings", async () => {
    for (const p of [
      "/../../etc/passwd",
      "/w/alpha/a/%2e%2e/%2e%2e/%2e%2e/%2e%2e/etc/passwd",
      "/..%2f..%2f..%2fetc%2fpasswd",
      "/w/alpha/a/private/secret.html",
      "/w/alpha/f/private/secret.png",
      "/w/alpha/f/attachments/evil.svg",
      "/w/alpha/f/attachments/unreferenced.png",
      "/w/",
      "/pagefind/",
    ]) {
      const r = await get(p);
      assert.equal(r.status, 404, p);
      assert.doesNotMatch(r.body, /root:|TOPSECRET/);
    }
  });

  test("answers only requests addressed to localhost or an allowed host name", async () => {
    assert.equal((await get("/", { host: "evil.example" })).status, 421);
    assert.equal((await get("/", { host: "pc.example.ts.net" })).status, 200);
    assert.equal((await get("/", { host: `localhost:${port}` })).status, 200);
  });

  test("accepts only GET and HEAD", async () => {
    assert.equal((await get("/", { method: "HEAD" })).status, 200);
    assert.equal((await get("/", { method: "POST" })).status, 405);
    assert.equal((await get("/", { method: "PUT" })).status, 405);
  });

  test("answers 503 to every request while unavailable, until a site is shown again", async () => {
    viewer.showUnavailable();
    assert.equal((await get("/")).status, 503);
    assert.equal((await get("/w/alpha/a/index.html")).status, 503);
    viewer.showSite(site);
    assert.equal((await get("/")).status, 200);
  });
});
