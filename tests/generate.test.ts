import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateProject, servicesFor, validateName } from '../src/core/generate.js';
import { UsageError } from '../src/lib/errors.js';
import { EnvFile } from '../src/modules/secrets/env-file.js';
import { captureLogger, fixtureEnv, tempDir } from './helpers.js';

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? (entry.name === '.git' ? [] : walk(path)) : [path];
  });
}

async function generate(type: 'shop' | 'cms', withCms = false) {
  const dir = join(tempDir(), 'my-store');
  const { logger, output } = captureLogger({ verbose: true });
  const result = await generateProject({
    dir,
    name: 'my-store',
    type,
    withCms,
    install: false,
    git: true,
    logger,
    toolkitVersion: '9.9.9',
    env: fixtureEnv(),
  });
  return { dir, result, output };
}

describe('validateName', () => {
  it('accepts lowercase npm-style names and rejects the rest with a hint', () => {
    for (const name of ['shop', 'my-store', 'a1', 'x']) expect(() => validateName(name)).not.toThrow();
    for (const name of ['', 'My-Store', '-x', 'x-', '1shop', 'a b', '../x', 'a/b'])
      expect(() => validateName(name)).toThrowError(UsageError);
  });
});

describe('servicesFor', () => {
  it('maps project types to services', () => {
    expect(servicesFor('shop', false)).toEqual(['storefront', 'backend']);
    expect(servicesFor('shop', true)).toEqual(['storefront', 'backend', 'cms']);
    expect(servicesFor('cms', true)).toEqual(['cms']);
  });
});

describe('shop create (from fixture starters)', () => {
  it('generates storefront and backend, records the sources, and leaves out what the manifest excludes', async () => {
    const { dir, result } = await generate('shop');
    expect(result.services).toEqual(['storefront', 'backend']);
    expect(existsSync(join(dir, 'storefront/app/app.vue'))).toBe(true);
    expect(existsSync(join(dir, 'backend/src/index.ts'))).toBe(true);
    // Excluded: the starter's README ("Fashion Store"), hooks, agent notes, the legacy storefront.
    expect(existsSync(join(dir, 'storefront/README.md'))).toBe(false);
    expect(existsSync(join(dir, 'storefront/.husky'))).toBe(false);
    expect(existsSync(join(dir, 'storefront/.claude'))).toBe(false);
    expect(existsSync(join(dir, 'storefront/CLAUDE.md'))).toBe(false);
    expect(existsSync(join(dir, 'backend/legacy.txt'))).toBe(false);
    expect(existsSync(join(dir, 'cms'))).toBe(false);

    const project = JSON.parse(readFileSync(join(dir, '.toolkit.json'), 'utf8'));
    expect(project.toolkit.version).toBe('9.9.9');
    expect(project.project).toEqual({ name: 'my-store', type: 'shop' });
    expect(Object.keys(project.services)).toEqual(['storefront', 'backend']);
    expect(project.services.backend.template.commit).toMatch(/^[0-9a-f]{40}$/);
  });

  it('edits package.json: names, port, removed prepare script', async () => {
    const { dir } = await generate('shop');
    const storefront = JSON.parse(readFileSync(join(dir, 'storefront/package.json'), 'utf8'));
    expect(storefront.name).toBe('my-store-storefront');
    expect(storefront.author).toBeUndefined();
    expect(storefront.scripts.prepare).toBeUndefined();
    expect(storefront.scripts.dev).toBe('nuxt dev --port 8000');
    expect(JSON.parse(readFileSync(join(dir, 'backend/package.json'), 'utf8')).name).toBe('my-store-backend');
  });

  it('writes env files from the templates: secrets in .env only, local defaults in both', async () => {
    const { dir } = await generate('shop');
    const env = EnvFile.parse(readFileSync(join(dir, 'backend/.env'), 'utf8'));
    const example = EnvFile.parse(readFileSync(join(dir, 'backend/.env.example'), 'utf8'));
    expect(env.get('JWT_SECRET')).toMatch(/^[0-9a-f]{64}$/);
    expect(example.get('JWT_SECRET')).toBe('');
    expect(env.get('DATABASE_URL')).toBe('postgres://postgres:postgres@localhost:5432/my_store_medusa');
    expect(example.get('DATABASE_URL')).toBe(env.get('DATABASE_URL'));
    expect(existsSync(join(dir, 'backend/.env.template'))).toBe(false);
    expect(statSync(join(dir, 'backend/.env')).mode & 0o777).toBe(0o600);
    // No pair partner (no CMS) means no half pair.
    expect(env.get('PAYLOAD_SSO_SECRET')).toBe('');
  });

  it('never leaves a secret, a placeholder secret or a reference to the toolkit outside git-ignored env files', async () => {
    const { dir } = await generate('shop', true);
    const secrets = ['backend', 'cms', 'storefront'].flatMap((service) => {
      const env = EnvFile.parse(readFileSync(join(dir, service, '.env'), 'utf8'));
      return env
        .keys()
        .map((key) => env.get(key)!)
        .filter((value) => /^[0-9a-f]{64}$/.test(value));
    });
    expect(secrets.length).toBeGreaterThanOrEqual(8);
    for (const file of walk(dir)) {
      const relativePath = relative(dir, file);
      const text = readFileSync(file, 'utf8');
      if (!/(^|\/)\.env$/.test(relativePath)) {
        for (const secret of secrets) expect(text, relativePath).not.toContain(secret);
      }
      expect(text, relativePath).not.toContain('supersecret');
      // The project is independent of the toolkit: the only mention is the README line and .toolkit.json.
      if (!['README.md', '.toolkit.json'].includes(relativePath))
        expect(text, relativePath).not.toMatch(/shop-toolkit|@lux\/commerce-cli/);
    }
  });

  it('with --with-cms wires the CMS: ports, shared pairs and URLs', async () => {
    const { dir } = await generate('shop', true);
    const cms = EnvFile.parse(readFileSync(join(dir, 'cms/.env'), 'utf8'));
    const backend = EnvFile.parse(readFileSync(join(dir, 'backend/.env'), 'utf8'));
    const storefront = EnvFile.parse(readFileSync(join(dir, 'storefront/.env'), 'utf8'));
    expect(cms.get('MEDUSA_SSO_SECRET')).toBe(backend.get('PAYLOAD_SSO_SECRET'));
    expect(cms.get('PREVIEW_SECRET')).toBe(storefront.get('NUXT_PAYLOAD_PREVIEW_SECRET'));
    expect(cms.get('PREVIEW_SECRET')).toMatch(/^[0-9a-f]{64}$/);
    expect(cms.get('DATABASE_URL')).toBe('postgresql://postgres:postgres@localhost:5432/my_store_cms');
    expect(cms.get('PAYLOAD_PUBLIC_SERVER_URL')).toBe('http://localhost:3001');
    expect(storefront.get('NUXT_PUBLIC_PAYLOAD_URL')).toBe('http://localhost:3001');
    expect(backend.get('PAYLOAD_PUBLIC_URL')).toBe('http://localhost:3001');
    expect(cms.get('STOREFRONT_URL')).toBe('http://localhost:8000');
    expect(JSON.parse(readFileSync(join(dir, 'cms/package.json'), 'utf8')).scripts.dev).toContain('next dev -p 3001');
    expect(readFileSync(join(dir, 'docker/postgres-init.sql'), 'utf8')).toContain('CREATE DATABASE my_store_cms;');
    expect(existsSync(join(dir, 'cms/docker-compose.yml'))).toBe(false);
  });

  it('writes a docker-compose with Redis for a backend and none for a CMS-only project', async () => {
    const shop = await generate('shop');
    expect(readFileSync(join(shop.dir, 'docker-compose.yml'), 'utf8')).toContain('redis:');
    const cms = await generate('cms');
    expect(readFileSync(join(cms.dir, 'docker-compose.yml'), 'utf8')).not.toContain('redis:');
  });

  it('initializes git and ignores .env at the root', async () => {
    const { dir, result } = await generate('shop');
    expect(result.gitInitialized).toBe(true);
    const ignored = execFileSync('git', ['-C', dir, 'check-ignore', 'backend/.env'], { encoding: 'utf8' });
    expect(ignored.trim()).toBe('backend/.env');
  });
});

describe('cms create (from fixture starter)', () => {
  it('generates a standalone CMS on port 3000 with its own secrets and no Medusa requirement', async () => {
    const { dir, result } = await generate('cms');
    expect(result.services).toEqual(['cms']);
    expect(existsSync(join(dir, 'cms/src/payload.config.ts'))).toBe(true);
    expect(existsSync(join(dir, 'cms/README.md'))).toBe(false);
    expect(existsSync(join(dir, 'storefront'))).toBe(false);
    expect(existsSync(join(dir, 'nuxt-app'))).toBe(false);
    const env = EnvFile.parse(readFileSync(join(dir, 'cms/.env'), 'utf8'));
    expect(env.get('PAYLOAD_SECRET')).toMatch(/^[0-9a-f]{64}$/);
    expect(env.get('PAYLOAD_PUBLIC_SERVER_URL')).toBe('http://localhost:3000');
    // The Medusa SSO pair has no partner here, so it stays empty (integration off).
    expect(env.get('MEDUSA_SSO_SECRET')).toBe('');
    expect(env.get('STOREFRONT_URL')).toBeUndefined();
    expect(JSON.parse(readFileSync(join(dir, 'cms/package.json'), 'utf8')).scripts.dev).toContain('next dev -p 3000');
  });
});

describe('install step', () => {
  it('runs pnpm install --frozen-lockfile in every service directory, quietly and with --verbose', async () => {
    // A stand-in pnpm records where and how it was called, so no network or real install is needed.
    const bin = tempDir();
    const log = join(bin, 'calls.log');
    writeFileSync(join(bin, 'pnpm'), `#!/bin/sh\necho "$PWD $@" >> "${log}"\n`, { mode: 0o755 });
    const env = { ...fixtureEnv(), PATH: `${bin}:${process.env.PATH}` };
    for (const verbose of [false, true]) {
      const dir = join(tempDir(), 'p');
      const result = await generateProject({
        dir,
        name: 'p',
        type: 'shop',
        install: true,
        git: false,
        logger: captureLogger({ verbose }).logger,
        toolkitVersion: '1',
        env,
      });
      expect(result.installed).toBe(true);
    }
    const calls = readFileSync(log, 'utf8').trim().split('\n');
    expect(calls).toHaveLength(4);
    expect(calls.every((line) => line.endsWith('install --frozen-lockfile'))).toBe(true);
    expect(calls[0]).toContain('/storefront ');
    expect(calls[1]).toContain('/backend ');
  });
});

describe('safety', () => {
  it('refuses to write into a directory that is not empty and leaves it untouched', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'mine.txt'), 'keep me');
    await expect(
      generateProject({
        dir,
        name: 'x',
        type: 'shop',
        install: false,
        git: false,
        logger: captureLogger().logger,
        toolkitVersion: '1',
        env: fixtureEnv(),
      }),
    ).rejects.toThrowError(/not empty/);
    expect(readFileSync(join(dir, 'mine.txt'), 'utf8')).toBe('keep me');
  });

  it('accepts an existing empty directory', async () => {
    const dir = tempDir();
    await generateProject({
      dir,
      name: 'x',
      type: 'cms',
      install: false,
      git: false,
      logger: captureLogger().logger,
      toolkitVersion: '1',
      env: fixtureEnv(),
    });
    expect(existsSync(join(dir, '.toolkit.json'))).toBe(true);
  });

  it('removes a half-generated project when a template cannot be fetched', async () => {
    const dir = join(tempDir(), 'broken');
    const env = { ...fixtureEnv(), SHOP_TEMPLATE_BACKEND_REPO: join(tempDir(), 'does-not-exist') };
    await expect(
      generateProject({
        dir,
        name: 'broken',
        type: 'shop',
        install: false,
        git: false,
        logger: captureLogger().logger,
        toolkitVersion: '1',
        env,
      }),
    ).rejects.toThrowError(/Could not fetch template/);
    expect(existsSync(dir)).toBe(false);
  });

  it('rejects a template pinned to something that is not a commit SHA', async () => {
    const dir = join(tempDir(), 'x');
    const env = { ...fixtureEnv(), SHOP_TEMPLATE_STOREFRONT_COMMIT: 'main' };
    await expect(
      generateProject({
        dir,
        name: 'x',
        type: 'shop',
        install: false,
        git: false,
        logger: captureLogger().logger,
        toolkitVersion: '1',
        env,
      }),
    ).rejects.toThrowError(/not a commit SHA/);
    mkdirSync(dir, { recursive: true });
  });
});
