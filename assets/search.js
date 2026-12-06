const form = document.querySelector("form.search");
const input = form.elements.namedItem("q");
const boxes = [...form.querySelectorAll('input[name="wiki"]')];
const status = document.querySelector(".status");
const list = document.querySelector(".results");
const titles = new Map(boxes.map((b) => [b.value, b.dataset.title]));

const params = new URLSearchParams(location.search);
input.value = params.get("q") ?? "";
const wanted = params.getAll("wiki");
if (wanted.length) for (const b of boxes) b.checked = wanted.includes(b.value);

let pagefindPromise;
const loadPagefind = () => {
  pagefindPromise ??= import("/pagefind/pagefind.js").then(async (pf) => {
    await pf.options({ baseUrl: "/" });
    return pf;
  });
  return pagefindPromise;
};

function textWithMarks(htmlText) {
  const doc = new DOMParser().parseFromString(htmlText, "text/html");
  const frag = document.createDocumentFragment();
  const visit = (node) => {
    for (const n of node.childNodes) {
      if (n.nodeType === Node.TEXT_NODE) frag.append(n.textContent);
      else if (n.nodeName === "MARK") {
        const m = document.createElement("mark");
        m.textContent = n.textContent;
        frag.append(m);
      } else visit(n);
    }
  };
  visit(doc.body);
  return frag;
}

function render(results) {
  list.replaceChildren();
  for (const r of results) {
    if (typeof r.url !== "string" || !r.url.startsWith("/w/")) continue;
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = r.url;
    a.textContent = r.meta?.title || r.url;
    const wiki = document.createElement("span");
    wiki.className = "wiki";
    wiki.textContent = titles.get(r.filters?.wiki?.[0]) ?? "";
    const p = document.createElement("p");
    p.append(textWithMarks(r.excerpt ?? ""));
    li.append(a, wiki, p);
    list.append(li);
  }
}

async function run() {
  const q = input.value.trim();
  const selected = boxes.filter((b) => b.checked).map((b) => b.value);
  const url = new URL(location.href);
  url.search = "";
  if (q) url.searchParams.set("q", q);
  if (selected.length !== boxes.length)
    for (const id of selected) url.searchParams.append("wiki", id);
  history.replaceState(null, "", url);

  if (!q) {
    status.textContent = "";
    list.replaceChildren();
    return;
  }
  if (!selected.length) {
    status.textContent = "検索対象の Wiki を選択してください。";
    list.replaceChildren();
    return;
  }
  try {
    const pf = await loadPagefind();
    const search = await pf.debouncedSearch(q, { filters: { wiki: { any: selected } } }, 200);
    if (search === null) return;
    const data = await Promise.all(search.results.slice(0, 50).map((r) => r.data()));
    status.textContent = `${search.results.length} 件${search.results.length > 50 ? "（上位 50 件を表示）" : ""}`;
    render(data);
  } catch (e) {
    status.textContent = "検索インデックスを読み込めませんでした。";
    console.error(e);
  }
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  run();
});
input.addEventListener("input", run);
for (const b of boxes) b.addEventListener("change", run);
if (input.value) run();
