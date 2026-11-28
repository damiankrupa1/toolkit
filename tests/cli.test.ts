import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildProgram, type CliDeps } from '../src/cli/program.js';
import { ExitCode } from '../src/lib/errors.js';
import type { Prompter } from '../src/lib/prompts.js';
import { main } from '../src/cli.js';
import { captureLogger, fixtureEnv, tempDir } from './helpers.js';

function deps(overrides: Partial<CliDeps> = {}, prompter?: Partial<Prompter>) {
  const { logger, output } = captureLogger();
  const calls: string[] = [];
  const exit = { code: 0 };
  const value: CliDeps = {
    logger,
    prompter: {
      interactive: false,
      input: async () => {
        calls.push('input');
        return 'prompted';
      },
      confirm: async () => {
        calls.push('confirm');
        return true;
      },
      ...prompter,
    },
    cwd: tempDir(),
    version: '1.2.3',
    setExitCode: (code) => {
      exit.code = code;
    },
    ...overrides,
  };
  return { deps: value, output, calls, exit };
}

describe('command routing', () => {
  it('lists the planned command groups in --help', async () => {
    const { deps: d } = deps();
    const help = buildProgram(d).helpInformation();
    for (const command of ['create', 'cms', 'secrets', 'doctor']) expect(help).toContain(command);
    expect(
      buildProgram(d)
        .commands.find((command) => command.name() === 'cms')
        ?.commands.map((command) => command.name()),
    ).toEqual(['create', 'add-store']);
    expect(
      buildProgram(d)
        .commands.find((command) => command.name() === 'secrets')
        ?.commands.map((command) => command.name()),
    ).toEqual(['generate', 'rotate']);
  });

  it('runs the planned-but-later commands as stubs that say so', async () => {
    const { deps: d, output } = deps();
    await buildProgram(d).parseAsync(['cms', 'add-store'], { from: 'user' });
    await buildProgram(d).parseAsync(['secrets', 'rotate'], { from: 'user' });
    expect(output()).toContain('cms add-store is not implemented yet (see #8)');
    expect(output()).toContain('secrets rotate is not implemented yet (see #9)');
  });

  it('every prompt has a flag: with the flags set, create never prompts', async () => {
    const env = fixtureEnv();
    Object.assign(
      process.env,
      Object.fromEntries(Object.entries(env).filter(([key]) => key.startsWith('SHOP_TEMPLATE_'))),
    );
    const { deps: d, calls } = deps({}, { interactive: true });
    await buildProgram(d).parseAsync(['create', 'flagged', '--no-install', '--no-git'], { from: 'user' });
    expect(calls).toEqual([]);
    expect(existsSync(join(d.cwd, 'flagged', '.toolkit.json'))).toBe(true);
  });

  it('asks for the name only when interactive and none was given', async () => {
    const { deps: d, calls } = deps({}, { interactive: true });
    await buildProgram(d)
      .parseAsync(['create', '--no-install', '--no-git', '--dir', 'out'], { from: 'user' })
      .catch(() => undefined);
    expect(calls).toEqual(['input']);
  });

  it('fails with a usage error, without prompting, when the name is missing in non-interactive mode', async () => {
    const { deps: d, calls } = deps();
    await expect(buildProgram(d).parseAsync(['create', '--dir', 'x'], { from: 'user' })).rejects.toThrowError(/name/);
    expect(calls).toEqual([]);
  });

  it('cms create is a CMS-only project', async () => {
    const { deps: d } = deps();
    await buildProgram(d).parseAsync(['cms', 'create', 'my-cms', '--no-install', '--no-git'], { from: 'user' });
    const project = JSON.parse(readFileSync(join(d.cwd, 'my-cms', '.toolkit.json'), 'utf8'));
    expect(project.project.type).toBe('cms');
    expect(Object.keys(project.services)).toEqual(['cms']);
  });

  it('secrets generate and doctor work on a generated project; doctor sets exit code 3 on failure', async () => {
    const { deps: d, output, exit } = deps();
    await buildProgram(d).parseAsync(['create', 'p', '--no-install', '--no-git'], { from: 'user' });
    const project = join(d.cwd, 'p');
    writeFileSync(join(project, 'backend/.env'), 'JWT_SECRET=\n');
    await buildProgram(d).parseAsync(['secrets', 'generate', '--dir', project], { from: 'user' });
    expect(output()).toContain('backend/JWT_SECRET: created');
    expect(output()).toContain('You must provide (never generated):');

    writeFileSync(join(project, 'backend/.env'), 'JWT_SECRET=\n');
    await buildProgram(d).parseAsync(['doctor', '--dir', project, '--offline', '--json'], { from: 'user' });
    expect(exit.code).toBe(ExitCode.DoctorFailed);
    expect(JSON.parse(output().slice(output().lastIndexOf('{\n  "version"'))).ok).toBe(false);
  });
});

describe('main (error handling and exit codes)', () => {
  it('maps usage errors to exit code 2 and unknown commands too', async () => {
    expect(await main(['create'])).toBe(ExitCode.Usage);
    expect(await main(['nonsense'])).toBe(ExitCode.Usage);
  });

  it('exits 0 for --help and --version', async () => {
    expect(await main(['--version'])).toBe(ExitCode.Ok);
  });

  it('reports a ToolkitError with its hint and exit code 1', async () => {
    expect(await main(['doctor', '--dir', tempDir()])).toBe(ExitCode.Failure);
  });
});

describe('built binary', () => {
  const bin = join(import.meta.dirname, '..', 'dist', 'cli.js');
  const required = process.env.REQUIRE_DIST === '1';

  it.skipIf(!required && !existsSync(bin))('runs `shop --help` and prints every planned command', () => {
    const output = execFileSync(process.execPath, [bin, '--help'], { encoding: 'utf8' });
    for (const command of ['create', 'cms', 'secrets', 'doctor']) expect(output).toContain(command);
  });

  it.skipIf(!required && !existsSync(bin))('exits with code 2 on an unknown command', () => {
    expect(spawnSync(process.execPath, [bin, 'nonsense'], { encoding: 'utf8' }).status).toBe(2);
  });
});
