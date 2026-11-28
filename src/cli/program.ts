import { resolve } from 'node:path';
import { Command } from 'commander';
import { resolveConfig, createSchema, CREATE_DEFAULTS } from '../core/config.js';
import { UsageError } from '../lib/errors.js';
import type { Logger } from '../lib/logger.js';
import type { Prompter } from '../lib/prompts.js';

export interface CliDeps {
  logger: Logger;
  prompter: Prompter;
  cwd: string;
  version: string;
  /** Receives the exit code a command wants; `main` applies it. */
  setExitCode: (code: number) => void;
}

const notImplemented = (deps: CliDeps, what: string, issue: string): void => {
  deps.logger.info(`${what} is not implemented yet (see ${issue}).`);
};

/**
 * The command tree. Handlers only translate arguments into calls of the core and modules, and print; command
 * modules are imported when a command runs, so `--help` loads nothing else.
 */
export function buildProgram(deps: CliDeps): Command {
  const program = new Command('shop')
    .description('Create and manage Nuxt + Medusa + Payload e-commerce projects')
    .version(deps.version, '-V, --version')
    .option('--verbose', 'print debug output (secrets are never printed)')
    .showHelpAfterError()
    .exitOverride();

  const common = (command: Command): Command => command.option('-y, --yes', 'never prompt; use flags and defaults');

  common(
    program
      .command('create [name]')
      .description('Generate a storefront (Nuxt) and a backend (Medusa) project')
      .option('--dir <path>', 'directory to create (default: ./<name>)')
      .option('--with-cms', 'also generate a Payload CMS wired to the shop')
      .option('--no-install', 'do not run pnpm install')
      .option('--no-git', 'do not run git init'),
  ).action(async (nameArg: string | undefined, flags: Record<string, unknown>) => {
    const name = nameArg ?? (deps.prompter.interactive ? await deps.prompter.input('Project name') : undefined);
    const { createProject } = await import('./commands/create.js');
    await createProject(deps, 'shop', resolveCreate(deps, name, flags));
  });

  const cms = program.command('cms').description('Payload CMS projects');
  common(
    cms
      .command('create [name]')
      .description('Generate a standalone Payload CMS')
      .option('--dir <path>', 'directory to create (default: ./<name>)')
      .option('--no-install', 'do not run pnpm install')
      .option('--no-git', 'do not run git init'),
  ).action(async (nameArg: string | undefined, flags: Record<string, unknown>) => {
    const name = nameArg ?? (deps.prompter.interactive ? await deps.prompter.input('Project name') : undefined);
    const { createProject } = await import('./commands/create.js');
    await createProject(deps, 'cms', resolveCreate(deps, name, { ...flags, withCms: undefined }));
  });
  cms
    .command('add-store')
    .description('Connect a Medusa store to an existing CMS (not implemented, #8)')
    .action(() => notImplemented(deps, 'cms add-store', '#8'));

  const secrets = program.command('secrets').description('Generate and check secrets');
  common(
    secrets
      .command('generate')
      .description('Create missing secrets, write them to the env files, refresh .env.example')
      .option('--dir <path>', 'project directory (default: current directory)')
      .option('--force', 'replace existing secrets (asks first when interactive)')
      .option('--fix-gitignore', 'add .env to .gitignore when it is not ignored'),
  ).action(async (flags: { dir?: string; force?: boolean; fixGitignore?: boolean }) => {
    const { generateSecrets } = await import('./commands/secrets.js');
    await generateSecrets(deps, {
      dir: resolve(deps.cwd, flags.dir ?? '.'),
      force: flags.force === true,
      fixGitignore: flags.fixGitignore === true,
    });
  });
  secrets
    .command('rotate')
    .description('Coordinated secret rotation (not implemented, #9)')
    .action(() => notImplemented(deps, 'secrets rotate', '#9'));

  program
    .command('doctor')
    .description('Check the configuration of a generated project (read only)')
    .option('--dir <path>', 'project directory (default: current directory)')
    .option('--offline', 'skip checks that need a running service')
    .option('--json', 'machine-readable output')
    .option('--only <prefix...>', 'run only checks whose id starts with a prefix')
    .action(async (flags: { dir?: string; offline?: boolean; json?: boolean; only?: string[] }) => {
      const { doctor } = await import('./commands/doctor.js');
      await doctor(deps, {
        dir: resolve(deps.cwd, flags.dir ?? '.'),
        offline: flags.offline === true,
        json: flags.json === true,
        ...(flags.only ? { only: flags.only } : {}),
      });
    });

  return program;
}

function resolveCreate(deps: CliDeps, name: string | undefined, flags: Record<string, unknown>) {
  if (!name)
    throw new UsageError(
      'A project name is required.',
      'Run: shop create <name>  (or answer the prompt in a terminal)',
    );
  const dir = typeof flags.dir === 'string' ? flags.dir : name ? name : undefined;
  return resolveConfig(
    createSchema,
    {
      name,
      dir: dir ? resolve(deps.cwd, dir) : undefined,
      withCms: flags.withCms === true ? true : undefined,
      install: flags.install as boolean | undefined,
      git: flags.git as boolean | undefined,
    },
    CREATE_DEFAULTS,
  );
}
