import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll } from 'vitest';
import { Logger, type LogSink } from '../src/lib/logger.js';

const created: string[] = [];

export function tempDir(prefix = 'shop-test-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  created.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

export function writeTree(root: string, files: Record<string, string>): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

/** A local git repository with one commit, standing in for a starter. Returns its path and commit SHA. */
export function fixtureRepo(files: Record<string, string>): { repo: string; commit: string } {
  const repo = tempDir('shop-fixture-');
  writeTree(repo, files);
  const git = (...args: string[]): string =>
    execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
      encoding: 'utf8',
    }).trim();
  git('init', '--quiet', '-b', 'main');
  git('add', '-A');
  git('commit', '--quiet', '-m', 'fixture');
  return { repo, commit: git('rev-parse', 'HEAD') };
}

/** A logger that records everything printed, so tests can search it. */
export function captureLogger(options: { verbose?: boolean } = {}): { logger: Logger; output: () => string } {
  const lines: string[] = [];
  const sink: LogSink = { out: (line) => lines.push(line), err: (line) => lines.push(line) };
  return { logger: new Logger(sink, options), output: () => lines.join('\n') };
}

export const STOREFRONT_FIXTURE = {
  'package.json': JSON.stringify({
    name: 'nuxt-starter-medusa',
    author: 'Someone',
    scripts: { dev: 'nuxt dev', prepare: 'husky' },
  }),
  '.env.template':
    '# Medusa API URL\nNUXT_PUBLIC_MEDUSA_BACKEND_URL=http://localhost:9000\nNUXT_PUBLIC_STRIPE_KEY=pk_test_your_stripe_publishable_key\nNUXT_PAYLOAD_PREVIEW_SECRET=\n',
  'app/app.vue': '<template><div /></template>\n',
  'README.md': '# Fashion Store\n',
  '.husky/pre-commit': 'pnpm lint-staged\n',
  '.claude/skills/x.md': 'agent notes\n',
  'CLAUDE.md': 'notes\n',
};

export const BACKEND_FIXTURE = {
  'apps/backend/package.json': JSON.stringify({ name: '@dtc/backend', scripts: { dev: 'medusa develop' } }),
  'apps/backend/.env.template':
    'STORE_CORS=http://localhost:8000\nJWT_SECRET=supersecret\nCOOKIE_SECRET=supersecret\nDATABASE_URL=\nPAYLOAD_SSO_SECRET=\n',
  'apps/backend/src/index.ts': 'export {};\n',
  'apps/storefront/legacy.txt': 'legacy storefront, must never be generated\n',
};

export const CMS_FIXTURE = {
  'payload-cms/package.json': JSON.stringify({
    name: 'simple-landing-page',
    scripts: { dev: 'next dev' },
    dependencies: { payload: '3.92.0', '@payloadcms/next': '3.92.0' },
  }),
  'payload-cms/.env.example':
    'DATABASE_URL=postgresql://postgres:postgres@localhost:5432/payload\nPAYLOAD_SECRET=\nMEDUSA_SSO_SECRET=\nPREVIEW_SECRET=\nNEWSLETTER_SUBMIT_TOKEN=\nNEWSLETTER_DISCOUNT_SECRET=\n',
  'payload-cms/docker-compose.yml': 'services: {}\n',
  'payload-cms/src/payload.config.ts': 'export {};\n',
  'nuxt-app/landing.vue': 'demo landing page\n',
};

/** Environment variables that point the three templates at local fixture repositories. */
export function fixtureEnv(): NodeJS.ProcessEnv {
  const storefront = fixtureRepo(STOREFRONT_FIXTURE);
  const backend = fixtureRepo(BACKEND_FIXTURE);
  const cms = fixtureRepo(CMS_FIXTURE);
  return {
    ...process.env,
    SHOP_TEMPLATE_STOREFRONT_REPO: storefront.repo,
    SHOP_TEMPLATE_STOREFRONT_COMMIT: storefront.commit,
    SHOP_TEMPLATE_BACKEND_REPO: backend.repo,
    SHOP_TEMPLATE_BACKEND_COMMIT: backend.commit,
    SHOP_TEMPLATE_CMS_REPO: cms.repo,
    SHOP_TEMPLATE_CMS_COMMIT: cms.commit,
  };
}
