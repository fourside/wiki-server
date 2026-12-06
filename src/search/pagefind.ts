import path from "node:path";
import * as pagefind from "pagefind";

export interface SearchDocument {
  url: string;
  html: string;
}

export async function writeSearchIndex(docs: SearchDocument[], siteDir: string): Promise<void> {
  const { index, errors } = await pagefind.createIndex({ forceLanguage: "ja" });
  if (!index) throw new Error(`pagefind: ${errors.join("; ")}`);
  try {
    for (const d of docs) {
      const r = await index.addHTMLFile({ url: d.url, content: d.html });
      if (r.errors.length) throw new Error(`pagefind: ${r.errors.join("; ")}`);
    }
    const out = await index.writeFiles({ outputPath: path.join(siteDir, "pagefind") });
    if (out.errors.length) throw new Error(`pagefind: ${out.errors.join("; ")}`);
  } finally {
    await pagefind.close();
  }
}
