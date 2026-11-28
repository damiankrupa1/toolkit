# Shop Toolkit

A CLI that creates and manages e-commerce projects built from three pieces: a **Nuxt storefront**, a **Medusa backend** and a **Payload CMS**. It generates a project, wires the services together, generates their secrets and checks that the result is configured correctly. A generated project is independent of this repository: it keeps working if the toolkit is deleted.

Epic and backlog: [#1](https://github.com/damiankrupa1/toolkit/issues/1). Status: **MVP** (see "What works, what does not" below).

## Requirements

- Node.js **22.13+** and pnpm **11** (`corepack enable`) — the baseline of the starters and of this CLI.
- `git` (templates are fetched from the starter repositories at generate time, decision [0001](docs/decisions/0001-templates-versioning-updates.md)) and network access for `shop create` / `shop cms create`.
- Docker, to run the generated PostgreSQL/Redis (`docker-compose.yml`).

## Run it

From source (the package is not published yet):

```bash
pnpm install
pnpm build
node dist/cli.js --help      # or: pnpm link --global, then `shop --help`
pnpm dev -- --help           # runs src/cli.ts directly
```

## Quick start

```bash
shop create my-store --with-cms   # storefront + Medusa backend + Payload CMS
cd my-store
docker compose up -d              # PostgreSQL and Redis
shop doctor                       # configuration and reachability checks
```

`README.md` inside the generated project lists the exact next steps (migrations, admin users, first start).

## Commands

| Command                                     | What it does                                                                                                                                                                              |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shop create [name]`                        | Storefront (`nuxtMedusa`) + backend (`medusaDemo/apps/backend`). `--with-cms` adds a Payload CMS wired to them. `--dir`, `--no-install`, `--no-git`, `--yes`.                             |
| `shop cms create [name]`                    | A standalone Payload CMS (`simple-landing-page-nuxt/payload-cms`).                                                                                                                        |
| `shop secrets generate`                     | Creates missing secrets, writes them to the `.env` files (mode 0600), refreshes `.env.example`. Never replaces a value without `--force` (and a yes when interactive). `--fix-gitignore`. |
| `shop doctor`                               | Read-only checks with a fix per problem. `--offline`, `--json`, `--only <id-prefix>`. Exit code 3 when a check fails.                                                                     |
| `shop cms add-store`, `shop secrets rotate` | Stubs: planned ([#8](https://github.com/damiankrupa1/toolkit/issues/8), [#9](https://github.com/damiankrupa1/toolkit/issues/9)).                                                          |

Every question has a flag, and `--yes` (or running in CI / without a terminal) never prompts. Exit codes: `0` ok, `1` failure, `2` usage error, `3` doctor found a failing check.

### `shop doctor` checks

`--json` prints `{ "version": 1, "ok": boolean, "summary": {pass,warn,fail,skip}, "checks": [{ "id", "status", "message", "fix"? }] }`. Ids: `node.version`, `pnpm.version`, `env.<service>.file|gitignored|secrets|weak|external|database`, `env.pair.<group>`, `deps.<service>`, `payload.versions`, `integration.preview-key`, `connect.*` (TCP to PostgreSQL/Redis, `GET /health` on Medusa, `GET /` on Payload). Output contains variable names and `host:port` only, never a value or a credential.

## Secrets

See [docs/secrets.md](docs/secrets.md) for the catalog: what is generated, what is shared between two services, what you must provide.

## What is generated, and what is yours

```text
my-store/
├── .toolkit.json         where each service came from (template repo + commit); informational
├── docker-compose.yml    local PostgreSQL (+ Redis). Local credentials, bound to 127.0.0.1
├── docker/postgres-init.sql
├── README.md             next steps for this project
├── storefront/           Nuxt (from nuxtMedusa), port 8000
├── backend/              Medusa (from medusaDemo/apps/backend), port 9000
└── cms/                  Payload (from simple-landing-page-nuxt/payload-cms), port 3001 (3000 standalone)
```

Each service is an independent project with its own `package.json` and lockfile. After generation everything is yours: the toolkit never touches the project again except `shop secrets generate` (env files) and `shop doctor` (read only). There is no `upgrade` command; see [docs/upgrading.md](docs/upgrading.md).

## What works, what does not (MVP)

Verified on 2026-11-28 by generating `my-store --with-cms` from the pinned commits: `pnpm install --frozen-lockfile` and the production build succeed for the storefront, backend and CMS; the built storefront starts and answers `200`; `shop doctor` runs on the real project. Covered by 78 automated tests, which generate from local fixture repositories without network.

**Not done / not verified:**

- **Starting the backend and CMS** was not tried (needs PostgreSQL and Redis; none was available). Migrations, first admin user and the Medusa/Payload round trips are unverified.
- **The templates are still one specific shop.** The storefront keeps its Polish/English copy, `pl` default country, BLIK/Przelewy24/InPost, and brand text in the i18n files and CMS types. Name, locale, country and currency are **not** parameters yet ([#5](https://github.com/damiankrupa1/toolkit/issues/5) audit). Only the project name, ports, database names, URLs and secrets change.
- **The CMS keeps the landing-page demo** (`Pages` collection and blocks) and the optional Medusa SSO/embed code. It works standalone (the first account becomes admin), but a "clean" variant needs changes in the starter ([#6](https://github.com/damiankrupa1/toolkit/issues/6)).
- The backend starts empty: no region, products or publishable key (the e2e seed of `medusaDemo` is a test fixture and is not shipped). The generated README says what to create.
- `--with-cms` goes slightly beyond the epic's MVP so that the shared secrets are real and testable; `cms add-store` (connecting an _existing_ CMS) is still [#8](https://github.com/damiankrupa1/toolkit/issues/8).
- No Windows testing. No telemetry, no plugin system, no self-update.
- CI: [`ci.yml`](.github/workflows/ci.yml) (typecheck, lint, format, tests on every PR) and [`generated-projects.yml`](.github/workflows/generated-projects.yml) (generate from the real pins, doctor, build each service). Neither has run on GitHub yet.

## Development

```bash
pnpm check        # typecheck, lint, format check, tests
pnpm test         # vitest; the built-binary smoke tests need `pnpm build` first (REQUIRE_DIST=1 makes them mandatory)
```

Layout: `src/cli` (commands, no business logic), `src/core` (generation, templates, project file), `src/modules` (secrets, diagnostics; usable without the CLI), `src/lib` (logger with redaction, errors, prompts). Templates are not in this repository: `src/core/templates/manifest.ts` pins the starter commits.

Tests override the template sources with local repositories through `SHOP_TEMPLATE_<STOREFRONT|BACKEND|CMS>_REPO` and `_COMMIT`.

The package is `private` and named `shop-toolkit` until the owner picks a name and scope ([#1](https://github.com/damiankrupa1/toolkit/issues/1), "Decisions that need the owner").
