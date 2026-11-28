import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ToolkitError } from '../src/lib/errors.js';
import { applySecrets, type SecretResult } from '../src/modules/secrets/apply.js';
import { CATALOG, GROUPS, findSpec, groupMembers } from '../src/modules/secrets/catalog.js';
import { EnvFile } from '../src/modules/secrets/env-file.js';
import { generateSecret } from '../src/modules/secrets/generate.js';
import { isIgnored } from '../src/modules/secrets/gitignore.js';
import { captureLogger, tempDir, writeTree } from './helpers.js';

const GITIGNORE = '.env\n.env.*\n!.env.example\n';

/** A project with a backend and a CMS, each with the env template the starters ship. */
function project(extra: Record<string, string> = {}): string {
  const root = tempDir();
  writeTree(root, {
    '.gitignore': GITIGNORE,
    'backend/.env.example':
      'JWT_SECRET=supersecret\nCOOKIE_SECRET=supersecret\nPAYLOAD_SSO_SECRET=\n# keep this comment\nDATABASE_URL=postgres://localhost/db\n',
    'cms/.env.example': 'PAYLOAD_SECRET=\nMEDUSA_SSO_SECRET=\nPREVIEW_SECRET=\n',
    ...extra,
  });
  return root;
}

const both = [
  { id: 'backend' as const, dir: 'backend' },
  { id: 'cms' as const, dir: 'cms' },
];

const read = (root: string, path: string): EnvFile => EnvFile.parse(readFileSync(join(root, path), 'utf8'));
const action = (results: SecretResult[], service: string, name: string): string | undefined =>
  results.find((entry) => entry.service === service && entry.name === name)?.action;

describe('catalog', () => {
  it('has unique variables and a valid group for every shared variable', () => {
    const keys = CATALOG.map((spec) => `${spec.service}:${spec.name}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const spec of CATALOG) if (spec.group) expect(GROUPS.some((group) => group.id === spec.group)).toBe(true);
  });

  it('models the two shared pairs of the starters', () => {
    expect(
      groupMembers('payload-sso')
        .map((spec) => `${spec.service}/${spec.name}`)
        .sort(),
    ).toEqual(['backend/PAYLOAD_SSO_SECRET', 'cms/MEDUSA_SSO_SECRET']);
    expect(
      groupMembers('payload-preview')
        .map((spec) => `${spec.service}/${spec.name}`)
        .sort(),
    ).toEqual(['cms/PREVIEW_SECRET', 'storefront/NUXT_PAYLOAD_PREVIEW_SECRET']);
  });

  it('marks the storefront API key as created in the CMS and never generates external credentials', () => {
    expect(findSpec('storefront', 'NUXT_PAYLOAD_PREVIEW_API_KEY')?.kind).toBe('created-in-cms');
    for (const spec of CATALOG.filter((candidate) => candidate.kind === 'external')) expect(spec.bytes).toBeUndefined();
  });
});

describe('generateSecret', () => {
  it('returns hex of the requested size and differs between calls', () => {
    const a = generateSecret(32);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(generateSecret(32)).not.toBe(a);
  });

  it('refuses a dangerously short secret', () => {
    expect(() => generateSecret(8)).toThrow(RangeError);
  });
});

describe('applySecrets', () => {
  it('creates generated secrets with the catalog length and writes .env with mode 0600', async () => {
    const root = project();
    const { logger } = captureLogger();
    const results = await applySecrets({ root, services: both, logger });
    const env = read(root, 'backend/.env');
    expect(env.get('JWT_SECRET')).toMatch(/^[0-9a-f]{64}$/);
    expect(env.get('JWT_SECRET')).not.toBe(env.get('COOKIE_SECRET'));
    expect(statSync(join(root, 'backend/.env')).mode & 0o777).toBe(0o600);
    expect(action(results, 'backend', 'JWT_SECRET')).toBe('created');
  });

  it('writes a shared pair once and to both files, and nothing else is shared', async () => {
    const root = project();
    await applySecrets({ root, services: both, logger: captureLogger().logger });
    const backend = read(root, 'backend/.env');
    const cms = read(root, 'cms/.env');
    expect(backend.get('PAYLOAD_SSO_SECRET')).toBe(cms.get('MEDUSA_SSO_SECRET'));
    expect(backend.get('PAYLOAD_SSO_SECRET')).not.toBe('');
    const values = [
      backend.get('JWT_SECRET'),
      backend.get('COOKIE_SECRET'),
      cms.get('PAYLOAD_SECRET'),
      cms.get('PREVIEW_SECRET'),
      backend.get('PAYLOAD_SSO_SECRET'),
    ];
    expect(new Set(values).size).toBe(values.length);
  });

  it('does not generate a half pair: the SSO secret needs both services, the preview secret only its owner', async () => {
    const root = project();
    const results = await applySecrets({ root, services: [{ id: 'cms', dir: 'cms' }], logger: captureLogger().logger });
    const cms = read(root, 'cms/.env');
    expect(cms.get('MEDUSA_SSO_SECRET')).toBe('');
    expect(action(results, 'cms', 'MEDUSA_SSO_SECRET')).toBe('skipped');
    expect(cms.get('PREVIEW_SECRET')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('copies an existing value to the empty other side of a pair', async () => {
    const root = project({ 'cms/.env': 'MEDUSA_SSO_SECRET=already-there-0123456789abcdef0123456789\n' });
    const results = await applySecrets({ root, services: both, logger: captureLogger().logger });
    expect(read(root, 'backend/.env').get('PAYLOAD_SSO_SECRET')).toBe('already-there-0123456789abcdef0123456789');
    expect(action(results, 'backend', 'PAYLOAD_SSO_SECRET')).toBe('filled-from-pair');
    expect(action(results, 'cms', 'MEDUSA_SSO_SECRET')).toBe('kept');
  });

  it('keeps existing secrets on a second run, byte for byte', async () => {
    const root = project();
    const { logger } = captureLogger();
    await applySecrets({ root, services: both, logger });
    const before = readFileSync(join(root, 'backend/.env'), 'utf8');
    const results = await applySecrets({ root, services: both, logger });
    expect(readFileSync(join(root, 'backend/.env'), 'utf8')).toBe(before);
    expect(results.filter((entry) => entry.action === 'created')).toEqual([]);
    expect(action(results, 'backend', 'JWT_SECRET')).toBe('kept');
  });

  it('produces different secrets in two independent projects', async () => {
    const a = project();
    const b = project();
    await applySecrets({ root: a, services: both, logger: captureLogger().logger });
    await applySecrets({ root: b, services: both, logger: captureLogger().logger });
    expect(read(a, 'backend/.env').get('JWT_SECRET')).not.toBe(read(b, 'backend/.env').get('JWT_SECRET'));
  });

  it('replaces only with --force and only after a yes', async () => {
    const root = project();
    const { logger } = captureLogger();
    await applySecrets({ root, services: both, logger });
    const before = read(root, 'backend/.env').get('JWT_SECRET');

    const asked: string[] = [];
    await applySecrets({
      root,
      services: both,
      logger,
      force: true,
      confirm: async (message) => (asked.push(message), false),
    });
    expect(asked).toHaveLength(1);
    expect(read(root, 'backend/.env').get('JWT_SECRET')).toBe(before);

    const results = await applySecrets({ root, services: both, logger, force: true, confirm: async () => true });
    expect(read(root, 'backend/.env').get('JWT_SECRET')).not.toBe(before);
    expect(action(results, 'backend', 'JWT_SECRET')).toBe('replaced');
    // The pair is replaced together, with one new value.
    expect(read(root, 'backend/.env').get('PAYLOAD_SSO_SECRET')).toBe(read(root, 'cms/.env').get('MEDUSA_SSO_SECRET'));
  });

  it('replaces without a question when --force is given and there is no way to ask', async () => {
    const root = project();
    const { logger } = captureLogger();
    await applySecrets({ root, services: both, logger });
    const before = read(root, 'cms/.env').get('PAYLOAD_SECRET');
    await applySecrets({ root, services: both, logger, force: true });
    expect(read(root, 'cms/.env').get('PAYLOAD_SECRET')).not.toBe(before);
  });

  it('reports a pair whose sides differ as a conflict and leaves both untouched', async () => {
    const root = project({
      'backend/.env': 'PAYLOAD_SSO_SECRET=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n',
      'cms/.env': 'MEDUSA_SSO_SECRET=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n',
    });
    const results = await applySecrets({ root, services: both, logger: captureLogger().logger });
    expect(action(results, 'backend', 'PAYLOAD_SSO_SECRET')).toBe('conflict');
    expect(read(root, 'backend/.env').get('PAYLOAD_SSO_SECRET')).toBe('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  });

  it('flags weak existing values without replacing them', async () => {
    const root = project({ 'backend/.env': 'JWT_SECRET=supersecret\n' });
    const results = await applySecrets({ root, services: both, logger: captureLogger().logger });
    expect(results.find((entry) => entry.name === 'JWT_SECRET')).toMatchObject({ action: 'kept', weak: true });
    expect(read(root, 'backend/.env').get('JWT_SECRET')).toBe('supersecret');
  });

  it('preserves comments and unrelated lines of an existing .env', async () => {
    const root = project({ 'backend/.env': '# mine\nCUSTOM=1\n\nJWT_SECRET=\n' });
    await applySecrets({ root, services: both, logger: captureLogger().logger });
    const text = readFileSync(join(root, 'backend/.env'), 'utf8');
    expect(text.startsWith('# mine\nCUSTOM=1\n\nJWT_SECRET=')).toBe(true);
  });

  it('lists external credentials as "you must provide" with the provider, and never generates them', async () => {
    const root = project();
    const results = await applySecrets({ root, services: both, logger: captureLogger().logger });
    expect(results.find((entry) => entry.name === 'STRIPE_API_KEY')).toMatchObject({
      action: 'must-provide',
      provider: 'Stripe',
    });
    expect(read(root, 'backend/.env').get('STRIPE_API_KEY')).toBe('');
    expect(results.find((entry) => entry.name === 'INPOST_API_TOKEN')?.provider).toBe('InPost');
  });

  it("treats the starters' sample credentials as not provided", async () => {
    const root = project({
      'storefront/.env.example': 'NUXT_PUBLIC_STRIPE_KEY=pk_test_your_stripe_publishable_key\n',
      '.gitignore': GITIGNORE,
    });
    const results = await applySecrets({
      root,
      services: [{ id: 'storefront', dir: 'storefront' }],
      logger: captureLogger().logger,
    });
    expect(action(results, 'storefront', 'NUXT_PUBLIC_STRIPE_KEY')).toBe('must-provide');
  });

  it('keeps .env.example free of values and complete against the catalog', async () => {
    const root = project();
    await applySecrets({ root, services: both, logger: captureLogger().logger });
    const example = read(root, 'backend/.env.example');
    expect(example.get('JWT_SECRET')).toBe('');
    expect(example.get('COOKIE_SECRET')).toBe('');
    expect(example.get('DATABASE_URL')).toBe('postgres://localhost/db');
    for (const spec of CATALOG.filter((candidate) => candidate.service === 'backend'))
      expect(example.has(spec.name)).toBe(true);
    expect(readFileSync(join(root, 'backend/.env.example'), 'utf8')).toContain('# keep this comment');
  });

  it('never lets a generated value reach the output, even in verbose mode and after an error', async () => {
    const root = project();
    const { logger, output } = captureLogger({ verbose: true });
    await applySecrets({ root, services: both, logger });
    const values = [...read(root, 'backend/.env').keys(), ...read(root, 'cms/.env').keys()]
      .flatMap((key) => [read(root, 'backend/.env').get(key), read(root, 'cms/.env').get(key)])
      .filter((value): value is string => Boolean(value) && /^[0-9a-f]{64}$/.test(value!));
    expect(values.length).toBeGreaterThan(5);
    // An error message that embeds a value is redacted by the logger.
    logger.error(`boom ${values[0]}`);
    for (const value of values) expect(output()).not.toContain(value);
  });

  it('refuses to write where .env is not git-ignored, and fixes it only on request', async () => {
    const root = project({ '.gitignore': 'node_modules\n' });
    const { logger } = captureLogger();
    await expect(applySecrets({ root, services: both, logger })).rejects.toThrowError(ToolkitError);
    await expect(applySecrets({ root, services: both, logger })).rejects.toThrowError(/not git-ignored/);
    await applySecrets({ root, services: both, logger, fixGitignore: true });
    expect(await isIgnored(root, 'backend/.env')).toBe(true);
    expect(await isIgnored(root, 'backend/.env.example')).toBe(false);
  });
});

describe('isIgnored', () => {
  it('understands plain names, globs, anchoring and negation', async () => {
    const root = tempDir();
    writeTree(root, { '.gitignore': '.env\n.env.*\n!.env.example\n/dist\n' });
    expect(await isIgnored(root, '.env')).toBe(true);
    expect(await isIgnored(root, 'a/b/.env')).toBe(true);
    expect(await isIgnored(root, 'a/.env.local')).toBe(true);
    expect(await isIgnored(root, 'a/.env.example')).toBe(false);
    expect(await isIgnored(root, 'dist/x.js')).toBe(true);
    expect(await isIgnored(root, 'a/dist/x.js')).toBe(false);
  });

  it('reads nested .gitignore files', async () => {
    const root = tempDir();
    writeTree(root, { 'svc/.gitignore': '.env\n' });
    writeFileSync(join(root, '.gitignore'), '');
    expect(await isIgnored(root, 'svc/.env')).toBe(true);
    expect(await isIgnored(root, '.env')).toBe(false);
  });
});
