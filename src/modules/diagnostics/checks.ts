import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isIgnored } from '../secrets/gitignore.js';
import {
  CATALOG,
  GROUPS,
  PLACEHOLDER_PATTERN,
  groupMembers,
  isWeak,
  type ServiceId,
  type VarSpec,
} from '../secrets/catalog.js';
import type { Check, CheckResult, DoctorContext } from './types.js';

const MIN_NODE = [22, 13, 0] as const;

const isEmpty = (value: string | undefined): boolean => value === undefined || value.trim() === '';

const pass = (id: string, message: string): CheckResult => ({ id, status: 'pass', message });
const warn = (id: string, message: string, fix: string): CheckResult => ({ id, status: 'warn', message, fix });
const fail = (id: string, message: string, fix: string): CheckResult => ({ id, status: 'fail', message, fix });
const skip = (id: string, message: string): CheckResult => ({ id, status: 'skip', message });

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function compareVersions(actual: string, minimum: readonly number[]): boolean {
  const parts = actual.replace(/^v/, '').split('.').map(Number);
  for (const [index, wanted] of minimum.entries()) {
    const have = parts[index] ?? 0;
    if (have !== wanted) return have > wanted;
  }
  return true;
}

const tools: Check = {
  id: 'tools',
  group: 'environment',
  async run(context) {
    const results: CheckResult[] = [];
    results.push(
      compareVersions(context.nodeVersion, MIN_NODE)
        ? pass('node.version', `Node ${context.nodeVersion} (needs ${MIN_NODE.join('.')} or newer)`)
        : fail(
            'node.version',
            `Node ${context.nodeVersion} is older than ${MIN_NODE.join('.')}`,
            'Install Node 22.13 or newer (for example with nvm).',
          ),
    );
    const pnpm = await context.pnpmVersion();
    if (!pnpm) results.push(fail('pnpm.version', 'pnpm was not found', 'Run "corepack enable", then try again.'));
    else if (!pnpm.startsWith('11.'))
      results.push(
        warn(
          'pnpm.version',
          `pnpm ${pnpm}; the starters use pnpm 11`,
          'Run "corepack enable" so the pinned pnpm 11 is used.',
        ),
      );
    else results.push(pass('pnpm.version', `pnpm ${pnpm}`));
    return results;
  },
};

const envFiles: Check = {
  id: 'env',
  group: 'environment',
  async run(context) {
    const results: CheckResult[] = [];
    for (const { id, dir } of context.services) {
      const env = context.envs.get(id);
      const where = `${dir}/.env`;
      if (!env) {
        results.push(
          fail(
            `env.${id}.file`,
            `${where} does not exist`,
            `Run "shop secrets generate" to create it from ${dir}/.env.example.`,
          ),
        );
        continue;
      }
      results.push(pass(`env.${id}.file`, `${where} exists`));

      results.push(
        (await isIgnored(context.root, `${dir}/.env`))
          ? pass(`env.${id}.gitignored`, `${where} is git-ignored`)
          : fail(
              `env.${id}.gitignored`,
              `${where} is not git-ignored`,
              'Add ".env" to .gitignore before committing anything.',
            ),
      );

      const specs = CATALOG.filter((spec) => spec.service === id);
      results.push(...requiredVariables(id, dir, specs, (name) => env.get(name)));
    }
    return results;
  },
};

function requiredVariables(
  id: ServiceId,
  dir: string,
  specs: VarSpec[],
  get: (name: string) => string | undefined,
): CheckResult[] {
  const results: CheckResult[] = [];
  const missing: string[] = [];
  const weak: string[] = [];
  const external: string[] = [];
  for (const spec of specs) {
    const value = get(spec.name);
    // A shared variable is allowed to be empty (the integration is then off); `env.pairs` judges it.
    if (spec.kind === 'generated' && !spec.group && isEmpty(value)) missing.push(spec.name);
    else if (spec.kind === 'generated' && !isEmpty(value) && isWeak(spec, value!)) weak.push(spec.name);
    else if (spec.kind === 'external' && (isEmpty(value) || PLACEHOLDER_PATTERN.test(value!))) external.push(spec.name);
  }
  results.push(
    missing.length === 0
      ? pass(`env.${id}.secrets`, `${dir}: every generated secret is set`)
      : fail(`env.${id}.secrets`, `${dir}: ${missing.join(', ')} is empty`, 'Run "shop secrets generate".'),
  );
  if (weak.length > 0) {
    results.push(
      fail(
        `env.${id}.weak`,
        `${dir}: ${weak.join(', ')} is a placeholder or too short`,
        'Run "shop secrets generate --force" to replace it.',
      ),
    );
  }
  if (external.length > 0) {
    results.push(
      warn(
        `env.${id}.external`,
        `${dir}: ${external.join(', ')} not provided yet`,
        'Fill these in from your Stripe/InPost/S3/Sentry accounts when you use them.',
      ),
    );
  }
  const connection = id === 'storefront' ? undefined : get('DATABASE_URL');
  if (id !== 'storefront') {
    results.push(
      isEmpty(connection)
        ? fail(
            `env.${id}.database`,
            `${dir}: DATABASE_URL is empty`,
            `Set DATABASE_URL in ${dir}/.env (docker compose up -d starts a local PostgreSQL).`,
          )
        : pass(`env.${id}.database`, `${dir}: DATABASE_URL is set`),
    );
  }
  return results;
}

const pairs: Check = {
  id: 'pairs',
  group: 'environment',
  async run(context) {
    const results: CheckResult[] = [];
    for (const group of GROUPS) {
      const members = groupMembers(group.id).filter((spec) => context.envs.get(spec.service));
      const label = groupMembers(group.id)
        .map((spec) => `${spec.service}/${spec.name}`)
        .join(' = ');
      if (members.length < 2) {
        results.push(skip(`env.pair.${group.id}`, `${label}: the other side is not in this project`));
        continue;
      }
      const values = members.map((spec) => context.envs.get(spec.service)!.get(spec.name));
      const set = values.filter((value) => !isEmpty(value));
      if (set.length === 0)
        results.push(skip(`env.pair.${group.id}`, `${label}: empty on both sides, the integration is off`));
      else if (set.length === members.length && new Set(set).size === 1)
        results.push(pass(`env.pair.${group.id}`, `${label}: identical`));
      else
        results.push(
          fail(
            `env.pair.${group.id}`,
            `${label}: the values differ or one side is empty`,
            'Run "shop secrets generate" to copy the value, or "--force" to create a new shared one.',
          ),
        );
    }
    return results;
  },
};

const dependencies: Check = {
  id: 'dependencies',
  group: 'environment',
  async run(context) {
    const results: CheckResult[] = [];
    for (const { id, dir } of context.services) {
      results.push(
        (await exists(join(context.root, dir, 'node_modules')))
          ? pass(`deps.${id}`, `${dir}: dependencies installed`)
          : warn(`deps.${id}`, `${dir}: dependencies are not installed`, `Run "pnpm install" in ${dir}.`),
      );
    }
    const cms = context.services.find((service) => service.id === 'cms');
    if (cms) results.push(await payloadVersions(context.root, cms.dir));
    return results;
  },
};

/** Payload packages must all be on the same exact version (the starter's own rule). */
async function payloadVersions(root: string, dir: string): Promise<CheckResult> {
  const id = 'payload.versions';
  try {
    const pkg = JSON.parse(await readFile(join(root, dir, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    const versions = Object.entries(pkg.dependencies ?? {}).filter(
      ([name]) => name === 'payload' || name.startsWith('@payloadcms/'),
    );
    const distinct = new Set(versions.map(([, version]) => version));
    if (versions.length === 0) return skip(id, `${dir}: no Payload packages found`);
    return distinct.size === 1
      ? pass(id, `${dir}: all ${versions.length} Payload packages are on ${[...distinct][0]}`)
      : fail(
          id,
          `${dir}: Payload packages are on different versions (${[...distinct].join(', ')})`,
          'Pin payload and every @payloadcms/* package to the same exact version.',
        );
  } catch {
    return warn(id, `${dir}/package.json could not be read`, 'Check that the CMS directory is intact.');
  }
}

const integration: Check = {
  id: 'integration',
  group: 'environment',
  async run(context) {
    const storefront = context.envs.get('storefront');
    if (!storefront || !context.envs.get('cms')) return [];
    const secret = storefront.get('NUXT_PAYLOAD_PREVIEW_SECRET');
    const key = storefront.get('NUXT_PAYLOAD_PREVIEW_API_KEY');
    if (isEmpty(secret))
      return [skip('integration.preview-key', 'storefront preview is off (no NUXT_PAYLOAD_PREVIEW_SECRET)')];
    return [
      isEmpty(key)
        ? warn(
            'integration.preview-key',
            'storefront: NUXT_PAYLOAD_PREVIEW_API_KEY is empty, so the draft preview answers 404',
            'Create a "Service Users" document in the CMS admin and put its API key into storefront/.env.',
          )
        : pass(
            'integration.preview-key',
            'storefront: NUXT_PAYLOAD_PREVIEW_API_KEY is set (the toolkit cannot check the key itself)',
          ),
    ];
  },
};

/** `host:port` of a connection URL, without credentials, or undefined when it cannot be parsed. */
export function endpointOf(url: string, defaultPort: number): { host: string; port: number } | undefined {
  try {
    const parsed = new URL(url);
    return { host: parsed.hostname, port: parsed.port ? Number(parsed.port) : defaultPort };
  } catch {
    return undefined;
  }
}

const connectivity: Check = {
  id: 'connectivity',
  group: 'connectivity',
  async run(context) {
    if (context.offline) return [skip('connect', 'skipped (--offline)')];
    const results: CheckResult[] = [];
    const tcp = async (
      id: string,
      label: string,
      url: string | undefined,
      port: number,
      fix: string,
    ): Promise<void> => {
      const endpoint = url ? endpointOf(url, port) : undefined;
      if (!endpoint) return void results.push(skip(id, `${label}: no valid URL configured`));
      const ok = await context.tcpReachable(endpoint.host, endpoint.port, 2000);
      results.push(
        ok
          ? pass(id, `${label} reachable at ${endpoint.host}:${endpoint.port}`)
          : fail(id, `${label} is not reachable at ${endpoint.host}:${endpoint.port}`, fix),
      );
    };
    const http = async (
      id: string,
      label: string,
      url: string | undefined,
      path: string,
      fix: string,
    ): Promise<void> => {
      if (isEmpty(url)) return void results.push(skip(id, `${label}: no URL configured`));
      const target = `${url!.replace(/\/+$/, '')}${path}`;
      const status = await context.httpStatus(target, 3000);
      const where = endpointOf(url!, 80);
      const name = where ? `${where.host}:${where.port}` : label;
      results.push(
        status !== undefined && status < 500
          ? pass(id, `${label} answered at ${name}`)
          : fail(id, `${label} did not answer at ${name}`, fix),
      );
    };

    const backend = context.envs.get('backend');
    if (backend) {
      await tcp(
        'connect.backend.postgres',
        'backend PostgreSQL',
        backend.get('DATABASE_URL'),
        5432,
        'Start the database: docker compose up -d',
      );
      await tcp('connect.backend.redis', 'Redis', backend.get('REDIS_URL'), 6379, 'Start Redis: docker compose up -d');
    }
    const cms = context.envs.get('cms');
    if (cms)
      await tcp(
        'connect.cms.postgres',
        'CMS PostgreSQL',
        cms.get('DATABASE_URL'),
        5432,
        'Start the database: docker compose up -d',
      );

    const storefront = context.envs.get('storefront');
    if (storefront) {
      await http(
        'connect.medusa',
        'Medusa backend',
        storefront.get('NUXT_PUBLIC_MEDUSA_BACKEND_URL'),
        '/health',
        'Start the backend: cd backend && pnpm dev',
      );
      if (!isEmpty(storefront.get('NUXT_PUBLIC_PAYLOAD_URL'))) {
        await http(
          'connect.payload',
          'Payload CMS',
          storefront.get('NUXT_PUBLIC_PAYLOAD_URL'),
          '/',
          'Start the CMS: cd cms && pnpm dev',
        );
      }
    } else if (cms) {
      await http(
        'connect.payload',
        'Payload CMS',
        cms.get('PAYLOAD_PUBLIC_SERVER_URL'),
        '/',
        'Start the CMS: cd cms && pnpm dev',
      );
    }
    return results;
  },
};

export const CHECKS: readonly Check[] = [tools, envFiles, pairs, dependencies, integration, connectivity];

export type { DoctorContext };
