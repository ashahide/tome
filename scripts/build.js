#!/usr/bin/env node
"use strict";
// Builds dist/tome.html: web/tome.html with its stylesheet and scripts
// inlined, so the one file is all of Tome. No dependencies.
//
//   node scripts/build.js [out.html]

const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const web = path.join(root, "web");
const out = path.resolve(process.argv[2] || path.join(root, "dist", "tome.html"));

let page = fs.readFileSync(path.join(web, "tome.html"), "utf8");
const read = (rel) => fs.readFileSync(path.join(web, rel), "utf8");

// A script or style can't contain its own closing tag.
const safe = (text, tag) => {
  const re = new RegExp(`</${tag}`, "gi");
  if (re.test(text)) throw new Error(`${tag} content contains </${tag}`);
  return text;
};

let styles = 0, scripts = 0;
page = page.replace(/<link rel="stylesheet" href="(static\/[a-z-]+\.css)">/g, (_, rel) => {
  styles++;
  return `<style>\n${safe(read(rel), "style")}</style>`;
});
page = page.replace(/<script src="(static\/[a-z-]+\.js)"><\/script>/g, (_, rel) => {
  scripts++;
  return `<script>\n${safe(read(rel), "script")}</script>`;
});
if (/\b(src|href)="static\//.test(page)) throw new Error("a static/ reference was left in the page");

// Nothing in the page may load anything from anywhere: its code and styles
// are inline, images (the portrait) are data: or blob: URLs. A sheet file is
// a copy of this page, so it keeps the policy, and a sheet someone sends you
// can't make your browser contact a server.
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; " +
  "base-uri 'none'; form-action 'none'";
const charset = '<meta charset="utf-8">';
if (!page.includes(charset)) throw new Error("no <meta charset> to put the security policy after");
page = page.replace(charset, `${charset}\n<meta http-equiv="Content-Security-Policy" content="${CSP}">`);
if (!styles || !scripts) throw new Error("no stylesheet or scripts found to inline");

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, page);
console.log(`wrote ${path.relative(process.cwd(), out) || out} (${Math.round(page.length / 1024)} KB, ${scripts} scripts, ${styles} stylesheet)`);
