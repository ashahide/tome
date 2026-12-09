## What and why

<!-- What this changes, and why. Link any issue it closes: "Closes #12". -->

## How it was checked

<!-- What you ran or tried, beyond the automatic checks. -->

## Checklist

- [ ] It targets `develop` (or is the `develop` → `main` release pull request).
- [ ] `make lint` and `make test` pass locally, or I've said above what I couldn't run.
- [ ] New behaviour has tests: unit tests in `tests/js/`, browser tests in `tests/browser/`.
- [ ] Every new control or value on the sheet has a tooltip (`data-help`).
- [ ] Docs are updated where behaviour changed: the guide in `docs/wiki/`, `docs/data-format.md`, the README, LEGAL.md.
- [ ] **Content:** no rules text, names or examples from outside the SRD 5.2.1, no campaign-setting names, and no personal data. Examples use invented names.
- [ ] **Data format:** if `docs/data-format.md` changed, `web/static/rules.js` and its tests match it.
- [ ] Commits use my GitHub no-reply email address.
