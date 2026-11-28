# Updating a generated project

There is no `shop upgrade` command (decision [0001](decisions/0001-templates-versioning-updates.md), option C1). A generated project is yours; the toolkit does not change it again.

`.toolkit.json` records, per service, the starter repository and the **exact commit** the service was generated from. To bring in newer starter changes by hand:

```bash
git clone https://github.com/damiankrupa1/nuxtMedusa.git /tmp/starter && cd /tmp/starter
git diff <commit from .toolkit.json>..origin/main -- . ':!README.md' ':!.claude' ':!CLAUDE.md'
```

Apply the parts you want to your service directory (`storefront/`, `backend/` — the starter's `apps/backend` — or `cms/` — the starter's `payload-cms`). Notes:

- Paths are the starter's own; the service is the starter's subdirectory copied to the project's service directory (see `src/core/templates/manifest.ts`, `subdir`).
- Files the toolkit leaves out (`README.md`, `.claude/`, `CLAUDE.md`, `.husky/`, `.github/`) and the `package.json` edits (name, description, `dev` port) will show up in the diff; skip them.
- Keep `.env` and your secrets as they are. New variables appear in the starter's `.env.template` / `.env.example`; add them to your `.env.example` and `.env`, then run `shop secrets generate` and `shop doctor`.
- Payload packages must all stay on one exact version (`shop doctor` checks it).
- Update `.toolkit.json` to the new commit when you are done, so the next diff starts from there.

A `shop upgrade` that prints this diff is the likely next step; a three-way merge is not planned.
