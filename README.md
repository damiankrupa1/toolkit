# Shop Toolkit

A CLI that creates and manages e-commerce projects built from a Nuxt storefront, a Medusa backend and a Payload CMS: it generates a project, wires the services together, generates their secrets and checks that the result works. A generated project is independent of this repository.

**Status: planning.** Nothing is implemented yet. The vision, backlog and open decisions live in the epic: [#1](https://github.com/damiankrupa1/toolkit/issues/1).

## Next steps

Per the epic's suggested order: #2 (template storage and versioning) and #3 (CLI foundation) first, then #4 (secrets), then #5 and #6 (generators).

## Principles

Strict TypeScript, secure defaults, few dependencies, explicit configuration, versioned templates, no secret in a template or in Git, generated projects tested automatically.

## Repository state

This repository currently contains only the minimal skeleton: `package.json` (private, no dependencies), a strict `tsconfig.json` and a `.gitignore` that keeps real `.env` files out of Git. The package name, Node/pnpm baseline and the CLI stack are still owner decisions (see #1), so none of them is fixed here.
