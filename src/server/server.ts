import http from "node:http";
import sirv from "sirv";
import { FONTS_URL_PREFIX } from "../build/fonts.ts";
import type { Config } from "../config.ts";

const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

const SECURITY_HEADERS = {
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
};

const CACHEABLE = "public, max-age=31536000, immutable";

function send(res: http.ServerResponse, status: number, body: string) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" }).end(body);
}

export function createViewerServer(cfg: Config, log: (msg: string) => void) {
  const { host, port, allowedHosts } = cfg.server;
  const allowedHostHeaders = new Set(
    ["localhost", "127.0.0.1", "[::1]", host, ...allowedHosts].flatMap((h) => [
      h.toLowerCase(),
      `${h.toLowerCase()}:${port}`,
    ]),
  );
  const loggedRejectedHosts = new Set<string>();
  const isAllowedHost = (hostHeader: string) => {
    if (allowedHostHeaders.has(hostHeader)) return true;
    if (!loggedRejectedHosts.has(hostHeader)) {
      loggedRejectedHosts.add(hostHeader);
      log(
        `rejected Host "${hostHeader.slice(0, 100)}" (add it to server.allowedHosts if expected)`,
      );
    }
    return false;
  };

  let serveSite: ReturnType<typeof sirv> | undefined;

  const server = http.createServer((req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    if (!isAllowedHost((req.headers.host ?? "").toLowerCase())) {
      return send(res, 421, "Misdirected Request");
    }
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method Not Allowed");
    if (!serveSite) return send(res, 503, "Service Unavailable: the last build failed");
    serveSite(req, res, () => send(res, 404, "Not Found"));
  });

  return {
    server,
    showSite(siteDir: string) {
      serveSite = sirv(siteDir, {
        dev: false,
        etag: false,
        extensions: ["html"],
        setHeaders: (res, pathname) => {
          if (pathname.startsWith(FONTS_URL_PREFIX)) res.setHeader("Cache-Control", CACHEABLE);
        },
      });
    },
    showUnavailable() {
      serveSite = undefined;
    },
  };
}
