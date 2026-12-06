import path from "node:path";

export type Resolution<T> = { status: "ok"; target: T } | { status: "missing" | "ambiguous" };

const keyOf = (p: string, stripMd: boolean) =>
  (stripMd ? p.replace(/\.md$/i, "") : p).normalize("NFC").toLowerCase();

export function createResolver<T extends { rel: string }>(files: readonly T[], stripMd: boolean) {
  const byPath = new Map<string, T[]>();
  const byName = new Map<string, T[]>();
  for (const f of files) {
    const key = keyOf(f.rel, stripMd);
    byPath.set(key, [...(byPath.get(key) ?? []), f]);
    const name = path.posix.basename(key);
    byName.set(name, [...(byName.get(name) ?? []), f]);
  }

  return (target: string, fromRel: string, relativeFirst: boolean): Resolution<T> => {
    const t = keyOf(target.trim().replace(/\\/g, "/"), stripMd);
    const fromDir = path.posix.dirname(fromRel);
    const relativeToSource = path.posix.join(keyOf(fromDir, false), t);
    const fromWikiRoot = path.posix.normalize(t.replace(/^\/+/, ""));
    const isExplicitlyRelative = t.startsWith("./") || t.startsWith("../");
    const pathCandidates = isExplicitlyRelative
      ? [relativeToSource]
      : relativeFirst
        ? [relativeToSource, fromWikiRoot]
        : [fromWikiRoot];
    const pathMatch = pathCandidates
      .filter((p) => !escapesWikiRoot(p))
      .map((p) => byPath.get(p) ?? [])
      .find((c) => c.length > 0);
    const isBareName = t !== "" && !t.includes("/");
    const nameMatch = isBareName ? (byName.get(t) ?? []) : [];
    return pickOne(pathMatch ?? nameMatch, fromDir);
  };
}

const escapesWikiRoot = (p: string) => p === ".." || p.startsWith("../");

function pickOne<T extends { rel: string }>(
  candidates: readonly T[],
  fromDir: string,
): Resolution<T> {
  if (candidates.length === 0) return { status: "missing" };
  if (candidates.length === 1) return { status: "ok", target: candidates[0]! };
  const inSameDirectory = candidates.filter((c) => path.posix.dirname(c.rel) === fromDir);
  return inSameDirectory.length === 1
    ? { status: "ok", target: inSameDirectory[0]! }
    : { status: "ambiguous" };
}
