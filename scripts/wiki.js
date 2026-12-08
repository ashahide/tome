#!/usr/bin/env node
"use strict";
// Builds the GitHub wiki from the repository's docs, so the docs are kept in
// one place: the repository. CI checks that it builds; .github/workflows/
// wiki.yml publishes it after each push to main.
//
//   node scripts/wiki.js [out-dir]     (default build/wiki)

const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const out = path.resolve(process.argv[2] || path.join(root, "build", "wiki"));
const repo = process.env.GITHUB_REPOSITORY || "ashahide/tome";
const branch = "main";
const blob = (p) => `https://github.com/${repo}/blob/${branch}/${p}`;
const raw = (p) => `https://github.com/${repo}/raw/${branch}/${p}`;

// Repository file -> wiki page.
const PAGES = [
  ["README.md", "Home"],
  ["docs/data-format.md", "Data-format"],
  ["LEGAL.md", "Legal"],
  ["CONTRIBUTING.md", "Contributing"],
  ["tests/data/README.md", "Test-data"],
];
const pageOf = new Map(PAGES);

// Rewrites a link target found in `from` (a repository path) for the wiki.
function target(from, href) {
  if (/^(https?:|mailto:|#)/.test(href)) return href;
  const [file, anchor] = href.split("#");
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(from), file));
  if (resolved.startsWith("..")) throw new Error(`${from}: link outside the repository: ${href}`);
  const page = pageOf.get(resolved);
  if (page) return page + (anchor ? `#${anchor}` : "");
  if (!fs.existsSync(path.join(root, resolved))) throw new Error(`${from}: broken link: ${href}`);
  return (/\.(png|jpe?g|gif|webp|svg)$/i.test(resolved) ? raw(resolved) : blob(resolved)) + (anchor ? `#${anchor}` : "");
}

// Links outside code: [text](target) and ![alt](target).
function rewrite(from, text) {
  return text.split(/(```[\s\S]*?```|`[^`\n]*`)/).map((part, i) => (i % 2
    ? part
    : part.replace(/(!?\[[^\]]*\]\()([^)\s]+)(\))/g, (_, open, href, close) => open + target(from, href) + close))).join("");
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const [file, page] of PAGES) {
  const src = fs.readFileSync(path.join(root, file), "utf8");
  fs.writeFileSync(path.join(out, `${page}.md`), rewrite(file, src));
}
fs.writeFileSync(path.join(out, "_Sidebar.md"), [
  "**Tome**", "",
  "- [Home](Home)",
  "- [Rules data format](Data-format)",
  "- [Legal notice](Legal)",
  "- [Contributing](Contributing)",
  "- [Test data](Test-data)",
  "",
].join("\n"));
fs.writeFileSync(path.join(out, "_Footer.md"),
  `Built from the repository's docs on \`${branch}\` by \`scripts/wiki.js\`. Edit them in the [repository](https://github.com/${repo}): changes made here are overwritten.\n`);
console.log(`wrote ${PAGES.length} pages to ${path.relative(process.cwd(), out) || out}`);
