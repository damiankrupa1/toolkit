import { chmodSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateProject } from '../src/core/generate.js';
import { endpointOf } from '../src/modules/diagnostics/checks.js';
import { runDoctor } from '../src/modules/diagnostics/run.js';
import type { DoctorContext, DoctorReport } from '../src/modules/diagnostics/types.js';
import { EnvFile } from '../src/modules/secrets/env-file.js';
import { captureLogger, fixtureEnv, tempDir } from './helpers.js';

async function generated(type: 'shop' | 'cms' = 'shop', withCms = true): Promise<string> {
  const dir = join(tempDir(), 'p');
  await generateProject({
    dir,
    name: 'p',
    type,
    withCms,
    install: false,
    git: false,
    logger: captureLogger().logger,
    toolkitVersion: '1',
    env: fixtureEnv(),
  });
  return dir;
}

const healthy: Partial<DoctorContext> = {
  tcpReachable: async () => true,
  httpStatus: async () => 200,
  pnpmVersion: async () => '11.5.0',
  nodeVersion: '22.14.0',
};

const status = (report: DoctorReport, id: string) => report.checks.find((check) => check.id === id)?.status;

function editEnv(dir: string, path: string, change: (env: EnvFile) => void): void {
  const file = join(dir, path);
  const env = EnvFile.parse(readFileSync(file, 'utf8'));
  change(env);
  writeFileSync(file, env.toString());
}

describe('shop doctor', () => {
  it('passes the environment checks of a freshly generated project', async () => {
    const report = await runDoctor({ root: await generated(), context: healthy });
    expect(report.checks.filter((check) => check.status === 'fail')).toEqual([]);
    expect(report.ok).toBe(true);
    expect(status(report, 'env.pair.payload-sso')).toBe('pass');
    expect(status(report, 'env.pair.payload-preview')).toBe('pass');
    expect(status(report, 'env.backend.secrets')).toBe('pass');
    expect(status(report, 'env.backend.gitignored')).toBe('pass');
    expect(status(report, 'connect.backend.postgres')).toBe('pass');
  });

  it('warns about what is still yours to do: third-party credentials, dependencies, the CMS API key', async () => {
    const report = await runDoctor({ root: await generated(), context: healthy });
    expect(status(report, 'env.backend.external')).toBe('warn');
    expect(status(report, 'deps.backend')).toBe('warn');
    expect(status(report, 'integration.preview-key')).toBe('warn');
  });

  it('fails with a fix for a missing variable, a mismatched pair and a placeholder secret', async () => {
    const dir = await generated();
    editEnv(dir, 'backend/.env', (env) => {
      env.set('JWT_SECRET', '');
      env.set('COOKIE_SECRET', 'supersecret');
      env.set('PAYLOAD_SSO_SECRET', 'a-different-value-0123456789abcdef0123');
    });
    const report = await runDoctor({ root: dir, context: healthy });
    expect(report.ok).toBe(false);
    expect(status(report, 'env.backend.secrets')).toBe('fail');
    expect(status(report, 'env.backend.weak')).toBe('fail');
    expect(status(report, 'env.pair.payload-sso')).toBe('fail');
    for (const check of report.checks.filter((entry) => entry.status === 'fail' || entry.status === 'warn')) {
      expect(check.fix, check.id).toBeTruthy();
    }
    expect(report.checks.find((check) => check.id === 'env.backend.secrets')?.message).toContain('JWT_SECRET');
  });

  it('fails on a wrong database URL (unreachable) and on a missing .env', async () => {
    const dir = await generated();
    editEnv(dir, 'cms/.env', (env) => env.set('DATABASE_URL', 'postgresql://u:pw@db.invalid:5999/x'));
    rmSync(join(dir, 'storefront/.env'));
    const report = await runDoctor({
      root: dir,
      context: { ...healthy, tcpReachable: async (host) => host !== 'db.invalid' },
    });
    expect(status(report, 'connect.cms.postgres')).toBe('fail');
    expect(status(report, 'env.storefront.file')).toBe('fail');
    expect(report.checks.find((check) => check.id === 'connect.cms.postgres')?.message).toContain('db.invalid:5999');
  });

  it('fails when Payload packages are on different versions', async () => {
    const dir = await generated();
    const file = join(dir, 'cms/package.json');
    const pkg = JSON.parse(readFileSync(file, 'utf8'));
    pkg.dependencies['@payloadcms/next'] = '3.91.0';
    writeFileSync(file, JSON.stringify(pkg));
    expect(status(await runDoctor({ root: dir, context: healthy }), 'payload.versions')).toBe('fail');
  });

  it('skips connectivity with --offline and runs only the selected checks with --only', async () => {
    const dir = await generated();
    const offline = await runDoctor({
      root: dir,
      offline: true,
      context: {
        ...healthy,
        tcpReachable: async () => {
          throw new Error('network used');
        },
      },
    });
    expect(status(offline, 'connect')).toBe('skip');
    const only = await runDoctor({ root: dir, only: ['env.pair'], context: healthy });
    expect(only.checks.map((check) => check.id).every((id) => id.startsWith('env.pair'))).toBe(true);
  });

  it('reports a Node version below the baseline', async () => {
    const report = await runDoctor({ root: await generated(), context: { ...healthy, nodeVersion: '20.16.0' } });
    expect(status(report, 'node.version')).toBe('fail');
  });

  it('has a stable, documented JSON shape and never contains a secret value', async () => {
    const dir = await generated();
    const report = await runDoctor({ root: dir, context: healthy });
    const json = JSON.stringify(report);
    expect(Object.keys(JSON.parse(json)).sort()).toEqual(['checks', 'ok', 'summary', 'version']);
    expect(JSON.parse(json).version).toBe(1);
    for (const service of ['backend', 'cms', 'storefront']) {
      const env = EnvFile.parse(readFileSync(join(dir, service, '.env'), 'utf8'));
      for (const key of env.keys()) {
        const value = env.get(key)!;
        if (/^[0-9a-f]{64}$/.test(value)) expect(json).not.toContain(value);
      }
    }
    // Credentials in a connection URL never appear either, only host and port.
    editEnv(dir, 'cms/.env', (env) => env.set('DATABASE_URL', 'postgresql://user:hunter2hunter2@db.example:5432/x'));
    const second = JSON.stringify(
      await runDoctor({ root: dir, context: { ...healthy, tcpReachable: async () => false } }),
    );
    expect(second).not.toContain('hunter2hunter2');
    expect(second).toContain('db.example:5432');
  });

  it('is read only: it does not touch any file', async () => {
    const dir = await generated();
    const file = join(dir, 'backend/.env');
    chmodSync(file, 0o400);
    const before = readFileSync(file, 'utf8');
    await runDoctor({ root: dir, context: healthy });
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('works for a CMS-only project and skips pairs whose partner is absent', async () => {
    const report = await runDoctor({ root: await generated('cms', false), context: healthy });
    expect(report.ok).toBe(true);
    expect(status(report, 'env.pair.payload-sso')).toBe('skip');
    expect(status(report, 'connect.payload')).toBe('pass');
  });

  it('refuses a directory that is not a generated project', async () => {
    await expect(runDoctor({ root: tempDir() })).rejects.toThrowError(/not a project generated by shop/);
  });
});

describe('endpointOf', () => {
  it('returns host and port without credentials and applies the default port', () => {
    expect(endpointOf('postgres://u:p@h:6543/db', 5432)).toEqual({ host: 'h', port: 6543 });
    expect(endpointOf('redis://localhost', 6379)).toEqual({ host: 'localhost', port: 6379 });
    expect(endpointOf('not a url', 1)).toBeUndefined();
  });
});
