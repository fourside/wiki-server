import { watch } from "node:fs";
import path from "node:path";
import { isHiddenName } from "../core/scan.ts";

const isInHiddenEntry = (relativeName: string) => relativeName.split(path.sep).some(isHiddenName);

export function watchDirectories(
  roots: readonly string[],
  debounceMs: number,
  onChange: () => void,
  onError: (error: Error) => void,
): { close(): void } {
  let timer: NodeJS.Timeout | undefined;
  const watchers = roots.map((root) =>
    watch(root, { recursive: true }, (_event, name) => {
      if (name !== null && isInHiddenEntry(name)) return;
      clearTimeout(timer);
      timer = setTimeout(onChange, debounceMs);
    }).on("error", onError),
  );
  return {
    close() {
      clearTimeout(timer);
      for (const w of watchers) w.close();
    },
  };
}
