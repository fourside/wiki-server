import { cp } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import notoSansJp from "@fontsource-variable/noto-sans-jp/package.json" with { type: "json" };

export const FONTS_URL_PREFIX = "/assets/fonts/";

const notoSansJpDir = path.dirname(
  fileURLToPath(import.meta.resolve("@fontsource-variable/noto-sans-jp")),
);
const notoSansJpUrlDir = `${FONTS_URL_PREFIX}noto-sans-jp-${notoSansJp.version}/`;

export const FONT_STYLESHEETS = [`${notoSansJpUrlDir}index.css`];

export async function copyFonts(siteDir: string): Promise<void> {
  for (const entry of ["index.css", "files", "LICENSE"]) {
    await cp(path.join(notoSansJpDir, entry), path.join(siteDir, notoSansJpUrlDir, entry), {
      recursive: true,
    });
  }
}
