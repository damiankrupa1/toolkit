# 0001: where templates live, how they are versioned, how projects are updated

Status: **accepted for the MVP** (decision issue #2). It was written together with the first implementation, so the owner should confirm or overrule it; the sections "Revisit when" say what would change it.

## Context

The generated projects come from three living starters: `nuxtMedusa` (storefront), `medusaDemo` (`apps/backend`) and `simple-landing-page-nuxt` (`payload-cms/`). They change several times a week, and none of them is a template yet: they are one specific shop. The toolkit must not modify them (epic #1).

## A. Where templates live

Options: (1) copy the starters into this repository, (2) fetch them from the starter repositories at generate time, (3) separate template repositories.

**Decision: (2), with a manifest in this repository.** The manifest (`src/core/templates/manifest.ts`) names, per component, the starter repository, an **exact commit SHA**, the sub-directory to use, which paths to leave out, and a few structured edits (`package.json` name, scripts to remove). `shop create` fetches that commit with `git` (a shallow fetch of one commit, no new dependency), copies the allowed files and applies the edits.

Why: no second copy of ~600 files that would drift within days; the starters stay the source of truth; the toolkit repository stays small. The cost is that generation needs network access and `git`. Tests do not: the manifest source can be overridden with a local repository (`SHOP_TEMPLATE_<ID>_REPO`), which is how the test suite generates projects offline.

Rejected: (1) drifts and needs a sync script from day one, (3) is a third copy to maintain.

**Placeholders:** none. Plain file copy plus structured edits to `package.json`; secrets and environment values go into `.env` files through the secrets module, not into template files. No template engine (nothing needs one yet).

## B. Versioning and compatibility

Template version = the pinned commit in the manifest; the toolkit version = the npm version. A given toolkit version always generates from the same commits, so the output is reproducible apart from secrets. Bumping a pin is a normal reviewed PR, which is also the place to run the generated-project checks.

A generated project records where it came from in **`.toolkit.json`** at its root (toolkit version, per-service template repository and commit, services present). It is informational: the project runs without it and without the toolkit. The toolkit uses it for `shop secrets` and `shop doctor` (which services exist, where their env files are).

## C. Updating a generated project

**Decision: not supported in the MVP (option 1).** There is no `upgrade` command. `.toolkit.json` records the commit, so a manual update is a normal `git diff <old>..<new>` in the starter repository, applied by hand (documented in `docs/upgrading.md`). `shop upgrade` printing a diff (option 2) is the likely next step; a three-way merge is not planned.

## Baseline

Node `>=22.13.0`, pnpm `11.5.0` (the starters' own `packageManager`). The toolkit itself uses the same baseline.

## Revisit when

- the starters become real templates (placeholders, no personal content): move to tagged releases instead of SHAs;
- fetching at generate time proves unreliable in CI: vendor the files;
- users ask for updates: add `shop upgrade` (diff only).

## How this is tested

Unit tests of the manifest and the copy/filter/edit logic; an integration test that generates all project types from local fixture repositories (no network); a scheduled CI job that generates from the real pinned commits (#11).
