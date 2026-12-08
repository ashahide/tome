// ESLint (flat config), run in CI with `npx eslint@10.16.0 .`. The rules are
// ESLint's recommended set, listed here so the config needs no packages.
"use strict";

const recommended = Object.fromEntries([
  "constructor-super", "for-direction", "getter-return", "no-async-promise-executor", "no-case-declarations",
  "no-class-assign", "no-compare-neg-zero", "no-cond-assign", "no-const-assign", "no-constant-binary-expression",
  "no-constant-condition", "no-control-regex", "no-debugger", "no-delete-var", "no-dupe-args", "no-dupe-class-members",
  "no-dupe-else-if", "no-dupe-keys", "no-duplicate-case", "no-empty-character-class", "no-empty-pattern",
  "no-empty-static-block", "no-ex-assign", "no-extra-boolean-cast", "no-fallthrough", "no-func-assign", "no-global-assign",
  "no-import-assign", "no-invalid-regexp", "no-irregular-whitespace", "no-loss-of-precision", "no-misleading-character-class",
  "no-new-native-nonconstructor", "no-nonoctal-decimal-escape", "no-obj-calls", "no-octal", "no-prototype-builtins",
  "no-redeclare", "no-regex-spaces", "no-self-assign", "no-setter-return", "no-shadow-restricted-names", "no-sparse-arrays",
  "no-this-before-super", "no-unexpected-multiline", "no-unreachable", "no-unsafe-finally", "no-unsafe-negation",
  "no-unsafe-optional-chaining", "no-unused-labels", "no-unused-private-class-members", "no-useless-backreference",
  "no-useless-catch", "no-useless-escape", "no-with", "require-yield", "use-isnan", "valid-typeof",
].map((rule) => [rule, "error"]));

const rules = {
  ...recommended,
  "no-empty": ["error", { allowEmptyCatch: true }],
  // The page's scripts share top-level names (sheet.js defines what ask.js
  // and whatif.js call), so a name used but not defined in one file is normal.
  "no-undef": "off",
  "no-unused-vars": ["error", { vars: "local", args: "after-used", caughtErrors: "none", varsIgnorePattern: "^_", argsIgnorePattern: "^_" }],
  "eqeqeq": ["error", "smart"],
  "no-eval": "error",
  "no-implied-eval": "error",
  "no-new-func": "error",
};

module.exports = [
  { ignores: ["dist/", "build/", "node_modules/", ".cache/", "rules/", "backups/", "exports/"] },
  { files: ["web/static/*.js"], languageOptions: { ecmaVersion: "latest", sourceType: "script" }, rules },
  { files: ["scripts/*.js", "tests/js/*.js", "eslint.config.js"], languageOptions: { ecmaVersion: "latest", sourceType: "commonjs" }, rules },
];
