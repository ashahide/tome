#!/usr/bin/env node
"use strict";
// Builds the GitHub wiki from the repository, so the docs live in one place:
//
//   docs/wiki/*.md         the guide, one page per file (links between them
//                          are written as Page.md, so they work in the repo too)
//   docs/wiki/images/      their screenshots
//   docs/data-format.md    split into a page per topic (SPLITS below)
//   LEGAL.md, CONTRIBUTING.md, tests/data/README.md   a page each
//
// Every link is rewritten for the wiki and checked, anchors included; so are
// the README's links into the wiki. CI builds it on the way into main;
// .github/workflows/wiki.yml publishes it after each push to main.
//
//   node scripts/wiki.js [out-dir]     (default build/wiki)

const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const out = path.resolve(process.argv[2] || path.join(root, "build", "wiki"));
const repo = process.env.GITHUB_REPOSITORY || "ashahide/tome";
const blob = (p) => `https://github.com/${repo}/blob/main/${p}`;
const wikiURL = `https://github.com/${repo}/wiki`;
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const posix = path.posix;

// GitHub's heading anchors: lower case, punctuation dropped, spaces to dashes.
const slug = (heading) => heading.trim().toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replace(/ /g, "-");
const headings = (text) => [...text.replace(/```[\s\S]*?```/g, "").matchAll(/^#{1,6} +(.+)$/gm)].map((m) => slug(m[1]));

// The data format, page by page: each page starts at the first heading listed.
const SPLITS = [
  { page: "Data-format", title: null, starts: [] }, // the introduction, Files and Records
  { page: "Data-format-rules-text", title: "Rules text", starts: ["### Rules text"] },
  { page: "Data-format-sources", title: "Sources", starts: ["### `source`: required, once per file"] },
  { page: "Data-format-classes", title: "Classes", starts: ["### `class`"] },
  { page: "Data-format-species-and-backgrounds", title: "Species and backgrounds", starts: ["### `species` and `species_variant`"] },
  { page: "Data-format-feats", title: "Feats and optional features", starts: ["### `feat` and `optional_feature`"] },
  { page: "Data-format-spells", title: "Spells", starts: ["### `spell`"] },
  { page: "Data-format-items", title: "Items and short kinds", starts: ["### `item`"] },
  { page: "Data-format-checks", title: "Checks", starts: ["## Checks when files are chosen"] },
  { page: "Checking-data-files", title: "Checking data files", starts: ["## Checking data files"] },
];

// Wiki pages: name -> { src (repository path), text }.
const pages = new Map();
const anchorPage = new Map(); // "docs/data-format.md#anchor" -> page, for the split file

for (const file of fs.readdirSync(path.join(root, "docs/wiki")).filter((f) => f.endsWith(".md")).sort()) {
  pages.set(file.slice(0, -3), { src: `docs/wiki/${file}`, text: read(`docs/wiki/${file}`) });
}
pages.set("Legal", { src: "LEGAL.md", text: read("LEGAL.md") });
pages.set("Contributing", { src: "CONTRIBUTING.md", text: read("CONTRIBUTING.md") });
pages.set("Test-data", { src: "tests/data/README.md", text: read("tests/data/README.md") });

{
  const src = "docs/data-format.md";
  const lines = read(src).split("\n");
  const begin = SPLITS.map((s) => (s.starts.length ? lines.indexOf(s.starts[0]) : 0));
  begin.forEach((at, i) => { if (at < 0) throw new Error(`${src}: no heading ${SPLITS[i].starts[0]} (update SPLITS)`); });
  SPLITS.forEach((s, i) => {
    let body = lines.slice(begin[i], begin[i + 1] ?? lines.length).join("\n").trim();
    if (s.title) {
      // A topic page: its own title, headings one level up, and a way back.
      body = body.replace(/^###(#*) /gm, "##$1 ");
      body = `# Data format: ${s.title}\n\n${body}\n\n[← The data format](Data-format)\n`;
    } else {
      body += `\n\n## Topics\n\n${SPLITS.slice(1).map((t) => `- [${t.title}](${t.page})`).join("\n")}\n`;
    }
    for (const a of headings(body)) anchorPage.set(`${src}#${a}`, s.page);
    pages.set(s.page, { src, text: body, split: true });
  });
}

const pageOfFile = new Map([...pages].filter(([, p]) => !p.split).map(([name, p]) => [p.src, name]));
const problems = [];

// Rewrites one link target in `from` (a repository path).
function target(from, page, href) {
  if (/^(mailto:|https?:)/.test(href)) {
    if (href.startsWith(wikiURL + "/")) {
      const [name, anchor] = href.slice(wikiURL.length + 1).split("#");
      if (!pages.has(name)) problems.push(`${from}: no wiki page ${name}`);
      else if (anchor && !headings(pages.get(name).text).includes(anchor)) problems.push(`${from}: no #${anchor} on wiki page ${name}`);
    }
    return href;
  }
  const [file, anchor] = href.split("#");
  if (!file) { // an anchor on this page (a split page has only its own part)
    if (!headings(pages.get(page).text).includes(anchor)) {
      const elsewhere = anchorPage.get(`${from}#${anchor}`);
      if (elsewhere) return `${elsewhere}#${anchor}`;
      problems.push(`${from}: no #${anchor} on page ${page}`);
    }
    return href;
  }
  if (pages.has(file) && !file.includes(".")) { // already a wiki page name (the split pages link so)
    if (anchor && !headings(pages.get(file).text).includes(anchor)) problems.push(`${from}: no #${anchor} on page ${file}`);
    return href;
  }
  const resolved = posix.normalize(posix.join(posix.dirname(from), file));
  if (resolved.startsWith("..")) { problems.push(`${from}: link outside the repository: ${href}`); return href; }
  if (resolved.startsWith("docs/wiki/images/")) {
    if (!fs.existsSync(path.join(root, resolved))) problems.push(`${from}: no image ${href}`);
    return resolved.slice("docs/wiki/".length);
  }
  if (resolved === "docs/data-format.md") {
    const to = anchor ? anchorPage.get(`${resolved}#${anchor}`) : "Data-format";
    if (!to) { problems.push(`${from}: no #${anchor} in the data format`); return href; }
    return to + (anchor ? `#${anchor}` : "");
  }
  const to = pageOfFile.get(resolved);
  if (to) {
    if (anchor && !headings(pages.get(to).text).includes(anchor)) problems.push(`${from}: no #${anchor} on page ${to}`);
    return to + (anchor ? `#${anchor}` : "");
  }
  if (!fs.existsSync(path.join(root, resolved))) { problems.push(`${from}: broken link: ${href}`); return href; }
  return blob(resolved) + (anchor ? `#${anchor}` : "");
}

// Links outside code: [text](target), ![alt](target) and <img src="target">.
function rewrite(from, page, text) {
  return text.split(/(```[\s\S]*?```|`[^`\n]*`)/).map((part, i) => (i % 2 ? part : part
    .replace(/(!?\[[^\]]*\]\()([^)\s]+)(\))/g, (_, open, href, close) => open + target(from, page, href) + close)
    .replace(/(<img [^>]*src=")([^"]+)(")/g, (_, open, href, close) => open + target(from, page, href) + close))).join("");
}

// The sidebar: every page, in reading order.
const NAV = [
  ["Using Tome", ["Home", "Getting-started", "Files-and-history", "Rules-data"]],
  ["The sheet", ["The-sheet", "Search", "Phone", "Building-a-character", "Combat", "Active-effects", "Conditions", "Roll-odds",
    "Spells", "Rests-and-resources", "Money-and-inventory", "Session-journal", "Ask", "What-if"]],
  ["Rules data format", SPLITS.map((s) => s.page)],
  ["Project", ["Development", "Contributing", "Legal", "Test-data"]],
];
const titleOf = (name) => {
  const split = SPLITS.find((s) => s.page === name);
  if (split) return split.title || "Overview";
  if (name === "Home") return "Home";
  return (pages.get(name).text.match(/^# +(.+)$/m)?.[1] ?? name).replace(/`/g, "");
};
const listed = NAV.flatMap(([, names]) => names);
for (const name of listed) if (!pages.has(name)) problems.push(`sidebar: no page ${name}`);
for (const name of pages.keys()) if (!listed.includes(name)) problems.push(`page ${name} isn't in the sidebar (NAV)`);

// The README links into the wiki: check them too.
rewrite("README.md", null, read("README.md"));

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, "images"), { recursive: true });
for (const [name, p] of pages) fs.writeFileSync(path.join(out, `${name}.md`), rewrite(p.src, name, p.text));
for (const img of fs.readdirSync(path.join(root, "docs/wiki/images"))) {
  fs.copyFileSync(path.join(root, "docs/wiki/images", img), path.join(out, "images", img));
}
fs.writeFileSync(path.join(out, "_Sidebar.md"), NAV.map(([head, names]) =>
  `**${head}**\n\n${names.map((n) => `- [${titleOf(n)}](${n})`).join("\n")}\n`).join("\n"));
fs.writeFileSync(path.join(out, "_Footer.md"),
  `Built from the [repository](https://github.com/${repo})'s \`docs/\` by \`scripts/wiki.js\`. Edit the docs there: changes made here are overwritten.\n`);

if (problems.length) {
  console.error(`The wiki has ${problems.length} problem(s):\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`wrote ${pages.size} pages to ${path.relative(process.cwd(), out) || out}`);
