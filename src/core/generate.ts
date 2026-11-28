import { access, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { ToolkitError, UsageError } from '../lib/errors.js';
import type { Logger } from '../lib/logger.js';
import { applySecrets, type SecretResult } from '../modules/secrets/apply.js';
import { EnvFile } from '../modules/secrets/env-file.js';
import type { ServiceId } from '../modules/secrets/catalog.js';
import { writeProject, type ProjectFile } from './project.js';
import { commandExists, run } from './process.js';
import { derivedEnv, dockerCompose, postgresInit, readme, rootGitignore, type ProjectLayout } from './project-files.js';
import { fetchCommit } from './templates/fetch.js';
import { COMPONENTS, resolveSource } from './templates/manifest.js';
import { materialize } from './templates/materialize.js';

export const PROJECT_NAME = /^[a-z][a-z0-9-]{0,62}[a-z0-9]$|^[a-z]$/;

export interface GenerateOptions {
  /** Directory to create. It must not exist, or be empty. */
  dir: string;
  name: string;
  type: 'shop' | 'cms';
  /** Also generate a Payload CMS next to the storefront and backend (`shop create --with-cms`). */
  withCms?: boolean;
  install?: boolean;
  git?: boolean;
  logger: Logger;
  toolkitVersion: string;
  env?: NodeJS.ProcessEnv;
}

export interface GenerateResult {
  dir: string;
  services: ServiceId[];
  secrets: SecretResult[];
  installed: boolean;
  gitInitialized: boolean;
}

export function validateName(name: string): void {
  if (!PROJECT_NAME.test(name)) {
    throw new UsageError(
      `"${name}" is not a valid project name.`,
      'Use lowercase letters, digits and dashes, starting with a letter (for example my-store).',
    );
  }
}

export function servicesFor(type: 'shop' | 'cms', withCms: boolean): ServiceId[] {
  if (type === 'cms') return ['cms'];
  return withCms ? ['storefront', 'backend', 'cms'] : ['storefront', 'backend'];
}

async function assertFreshDirectory(dir: string): Promise<void> {
  try {
    const entries = await readdir(dir);
    if (entries.length > 0) {
      throw new ToolkitError(`${dir} already exists and is not empty. shop never writes into an existing project.`, {
        hint: 'Choose another directory name.',
      });
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

export async function generateProject(options: GenerateOptions): Promise<GenerateResult> {
  const { logger } = options;
  validateName(options.name);
  const dir = resolve(options.dir);
  await assertFreshDirectory(dir);

  const services = servicesFor(options.type, options.withCms === true);
  const withShop = options.type === 'shop';
  const layout: ProjectLayout = {
    name: options.name,
    services,
    // Next and Nuxt both default to 3000: with a storefront in the project the CMS moves to 3001.
    ports: { storefront: 8000, backend: 9000, cms: withShop ? 3001 : 3000 },
  };

  const created = !(await exists(dir));
  await mkdir(dir, { recursive: true });
  try {
    const project: ProjectFile = {
      toolkit: { version: options.toolkitVersion },
      project: { name: options.name, type: options.type },
      services: {},
    };

    for (const id of services) {
      const component = COMPONENTS[id];
      const source = resolveSource(component, options.env);
      logger.info(`Fetching ${id} template (${source.commit.slice(0, 7)})...`);
      const checkout = await fetchCommit(source.repo, source.commit);
      try {
        const files = await materialize(component, checkout.dir, join(dir, id), {
          projectName: options.name,
          ports: layout.ports,
        });
        logger.debug(`${id}: ${files.length} files`);
      } finally {
        await checkout.cleanup();
      }
      project.services[id] = { dir: id, template: { repo: source.repo, commit: source.commit } };

      // Non-secret local defaults go into `.env.example`; `.env` is created from it by the secrets step.
      const examplePath = join(dir, id, '.env.example');
      const example = (await exists(examplePath)) ? await EnvFile.read(examplePath) : EnvFile.parse('');
      for (const [key, value] of Object.entries(derivedEnv(id, layout))) example.set(key, value);
      await example.write(examplePath);
    }

    await writeFile(join(dir, '.gitignore'), rootGitignore());
    await writeFile(join(dir, 'docker-compose.yml'), dockerCompose(layout));
    await mkdir(join(dir, 'docker'), { recursive: true });
    await writeFile(join(dir, 'docker', 'postgres-init.sql'), postgresInit(layout));
    await writeFile(join(dir, 'README.md'), readme(layout));
    await writeProject(dir, project);

    const secrets = await applySecrets({
      root: dir,
      services: services.map((id) => ({ id, dir: id })),
      logger,
    });

    let gitInitialized = false;
    if (options.git !== false && (await commandExists('git'))) {
      await run('git', ['init', '--quiet', '-b', 'main', dir]);
      gitInitialized = true;
    }

    let installed = false;
    if (options.install === true) {
      for (const id of services) {
        logger.info(`Installing ${id} dependencies (pnpm install)...`);
        await run('pnpm', ['install', '--frozen-lockfile'], {
          cwd: join(dir, id),
          stdio: logger.verbose ? 'inherit' : 'pipe',
          ...(options.env ? { env: options.env } : {}),
        });
      }
      installed = true;
    }

    return { dir, services, secrets, installed, gitInitialized };
  } catch (error) {
    // Leave nothing half-generated behind (the directory was new or empty when we started).
    if (created) await rm(dir, { recursive: true, force: true });
    else for (const entry of await readdir(dir)) await rm(join(dir, entry), { recursive: true, force: true });
    throw error;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
