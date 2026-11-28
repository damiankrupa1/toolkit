import { access, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ToolkitError } from '../../lib/errors.js';
import type { Logger } from '../../lib/logger.js';
import {
  CATALOG,
  GROUPS,
  PLACEHOLDER_PATTERN,
  groupMembers,
  groupSpec,
  isWeak,
  specsFor,
  type ServiceId,
  type VarSpec,
} from './catalog.js';
import { EnvFile } from './env-file.js';
import { generateSecret } from './generate.js';
import { addEnvToGitignore, isIgnored } from './gitignore.js';

export type SecretAction =
  'created' | 'kept' | 'filled-from-pair' | 'replaced' | 'must-provide' | 'skipped' | 'conflict';

/** What happened to one variable. Never contains a value. */
export interface SecretResult {
  service: ServiceId;
  name: string;
  action: SecretAction;
  provider?: string;
  /** The existing value is a placeholder or shorter than the catalog's minimum. */
  weak?: boolean;
  detail?: string;
}

export interface ApplyOptions {
  /** Project root: where `.gitignore` and the service directories are. */
  root: string;
  services: { id: ServiceId; dir: string }[];
  logger: Logger;
  /** Replace secrets that already have a value (after `confirm`). */
  force?: boolean;
  /** Ask the user; only called when `force` is set and the run is interactive. */
  confirm?: (message: string) => Promise<boolean>;
  /** Add `.env` to `.gitignore` when it is not ignored, instead of refusing. */
  fixGitignore?: boolean;
}

const isEmpty = (value: string | undefined): boolean => value === undefined || value.trim() === '';

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

interface Loaded {
  id: ServiceId;
  dir: string;
  envPath: string;
  env: EnvFile;
  example: EnvFile;
  examplePath: string;
}

/**
 * Create every locally generated secret of the project, write it to the right env file, keep `.env.example`
 * free of values, and list what the user has to provide. A library function: no prompts (the caller passes
 * `confirm`), no output (the caller prints the returned report).
 */
export async function applySecrets(options: ApplyOptions): Promise<SecretResult[]> {
  const { root, logger } = options;
  const loaded: Loaded[] = [];

  for (const { id, dir } of options.services) {
    const examplePath = join(root, dir, '.env.example');
    const envPath = join(root, dir, '.env');
    const example = (await exists(examplePath)) ? await EnvFile.read(examplePath) : EnvFile.parse('');

    // .env.example: every catalog variable, none with a value of its own.
    for (const spec of specsFor(id)) {
      if (!example.has(spec.name)) example.append(spec.name, '', commentFor(spec));
      else if (spec.kind === 'generated' || spec.kind === 'created-in-cms') example.set(spec.name, '');
    }
    await example.write(examplePath);

    // `.env` must never be committed: refuse before anything secret is written.
    const envRelative = join(dir, '.env');
    if (!(await isIgnored(root, envRelative))) {
      if (!options.fixGitignore) {
        throw new ToolkitError(`${envRelative} is not git-ignored, so a secret written there could be committed.`, {
          hint: 'Add ".env" to .gitignore, or run again with --fix-gitignore.',
        });
      }
      await addEnvToGitignore(root);
    }
    if (!(await exists(envPath))) await copyFile(examplePath, envPath);
    const env = await EnvFile.read(envPath);

    for (const spec of specsFor(id)) logger.registerSecret(env.get(spec.name));
    loaded.push({ id, dir, envPath, env, example, examplePath });
  }

  const byService = new Map(loaded.map((entry) => [entry.id, entry]));
  const results: SecretResult[] = [];
  const replacements: { service: ServiceId; name: string; value?: string }[] = [];

  // Plan: group members first (one value, several files), then the rest.
  const handled = new Set<string>();
  for (const group of GROUPS) {
    const members = groupMembers(group.id).filter((spec) => byService.has(spec.service));
    if (members.length === 0) continue;
    for (const member of members) handled.add(`${member.service}:${member.name}`);

    const values = members.map((spec) => ({ spec, value: byService.get(spec.service)!.env.get(spec.name) }));
    const distinct = new Set(values.flatMap(({ value }) => (isEmpty(value) ? [] : [value!])));
    const owner = groupSpec(group.id).owner;
    const allPresent = groupMembers(group.id).every((spec) => byService.has(spec.service));
    const mayGenerate = byService.has(owner) && (group.generateWhen === 'owner' || allPresent);

    if (distinct.size === 0) {
      if (!mayGenerate) {
        for (const { spec } of values)
          results.push(result(spec, 'skipped', { detail: 'its partner service is not in this project' }));
        continue;
      }
      const secret = newSecret(members[0]!, logger);
      for (const { spec } of values) {
        set(byService, spec, secret);
        results.push(result(spec, 'created'));
      }
    } else if (distinct.size === 1) {
      const shared = [...distinct][0]!;
      for (const { spec, value } of values) {
        if (isEmpty(value)) {
          set(byService, spec, shared);
          results.push(result(spec, 'filled-from-pair'));
        } else {
          results.push(result(spec, 'kept', { weak: isWeak(spec, value!) }));
        }
      }
      if (options.force) for (const { spec } of values) replacements.push({ service: spec.service, name: spec.name });
    } else {
      for (const { spec } of values)
        results.push(result(spec, 'conflict', { detail: 'the services hold different values' }));
      if (options.force) for (const { spec } of values) replacements.push({ service: spec.service, name: spec.name });
    }
  }

  for (const spec of CATALOG) {
    if (handled.has(`${spec.service}:${spec.name}`) || !byService.has(spec.service)) continue;
    const value = byService.get(spec.service)!.env.get(spec.name);
    if (spec.kind === 'generated') {
      if (isEmpty(value)) {
        set(byService, spec, newSecret(spec, logger));
        results.push(result(spec, 'created'));
      } else {
        results.push(result(spec, 'kept', { weak: isWeak(spec, value!) }));
        if (options.force) replacements.push({ service: spec.service, name: spec.name });
      }
    } else if (isEmpty(value) || PLACEHOLDER_PATTERN.test(value!)) {
      results.push(result(spec, 'must-provide', spec.provider ? { provider: spec.provider } : {}));
    } else {
      results.push(result(spec, 'kept', { weak: isWeak(spec, value!) }));
    }
  }

  // --force: only after an explicit yes. Without `confirm` (non-interactive) `--force` is the yes.
  if (replacements.length > 0) {
    const names = replacements.map((entry) => `${entry.service}/${entry.name}`).join(', ');
    const approved = options.confirm
      ? await options.confirm(
          `Replace ${replacements.length} existing secret(s) (${names})? Sessions and API keys signed with them stop working.`,
        )
      : true;
    if (approved) replaceSecrets(byService, replacements, results, logger);
  }

  for (const entry of loaded) await entry.env.write(entry.envPath);
  return results.sort((a, b) => a.service.localeCompare(b.service) || a.name.localeCompare(b.name));
}

function replaceSecrets(
  byService: Map<ServiceId, Loaded>,
  replacements: { service: ServiceId; name: string }[],
  results: SecretResult[],
  logger: Logger,
): void {
  const regenerated = new Map<string, string>();
  for (const { service, name } of replacements) {
    const spec = CATALOG.find((candidate) => candidate.service === service && candidate.name === name)!;
    const key = spec.group ?? `${service}:${name}`;
    let secret = regenerated.get(key);
    if (!secret) {
      secret = newSecret(spec, logger);
      regenerated.set(key, secret);
    }
    set(byService, spec, secret);
    const existing = results.find((entry) => entry.service === service && entry.name === name);
    if (existing) {
      existing.action = 'replaced';
      delete existing.detail;
    }
  }
}

function newSecret(spec: VarSpec, logger: Logger): string {
  const secret = generateSecret(spec.bytes ?? 32);
  logger.registerSecret(secret);
  return secret;
}

function set(byService: Map<ServiceId, Loaded>, spec: VarSpec, value: string): void {
  byService.get(spec.service)!.env.set(spec.name, value, commentFor(spec));
}

function result(spec: VarSpec, action: SecretAction, extra: Partial<SecretResult> = {}): SecretResult {
  return { service: spec.service, name: spec.name, action, ...extra };
}

function commentFor(spec: VarSpec): string {
  const kind =
    spec.kind === 'generated'
      ? ' (generated by shop)'
      : spec.kind === 'external'
        ? ` (provide your ${spec.provider} credential)`
        : '';
  return `${spec.note}${kind}`;
}
