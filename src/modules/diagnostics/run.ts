import { access } from 'node:fs/promises';
import { connect } from 'node:net';
import { join } from 'node:path';
import { presentServices, readProject } from '../../core/project.js';
import { run } from '../../core/process.js';
import { EnvFile } from '../secrets/env-file.js';
import type { ServiceId } from '../secrets/catalog.js';
import { CHECKS } from './checks.js';
import type { CheckResult, CheckStatus, DoctorContext, DoctorReport } from './types.js';

export interface DoctorOptions {
  root: string;
  offline?: boolean;
  /** Only run checks whose id starts with one of these prefixes. */
  only?: string[];
  context?: Partial<DoctorContext>;
}

async function tcpReachable(host: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (ok: boolean): void => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/** GET with a timeout. Only reads a status code: GET is safe against any environment. */
async function httpStatus(url: string, timeoutMs: number): Promise<number | undefined> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'manual' });
    await response.body?.cancel();
    return response.status;
  } catch {
    return undefined;
  }
}

async function pnpmVersion(): Promise<string | undefined> {
  try {
    return (await run('pnpm', ['--version'])).stdout.trim();
  } catch {
    return undefined;
  }
}

export async function runDoctor(options: DoctorOptions): Promise<DoctorReport> {
  const project = await readProject(options.root);
  const services = presentServices(project);
  const envs = new Map<ServiceId, EnvFile | undefined>();
  for (const { id, dir } of services) {
    const path = join(options.root, dir, '.env');
    try {
      await access(path);
      envs.set(id, await EnvFile.read(path));
    } catch {
      envs.set(id, undefined);
    }
  }

  const context: DoctorContext = {
    root: options.root,
    project,
    services,
    envs,
    offline: options.offline === true,
    tcpReachable,
    httpStatus,
    nodeVersion: process.versions.node,
    pnpmVersion,
    ...options.context,
  };

  const checks: CheckResult[] = [];
  for (const check of CHECKS) {
    for (const result of await check.run(context)) {
      if (!options.only || options.only.some((prefix) => result.id.startsWith(prefix))) checks.push(result);
    }
  }
  const summary: Record<CheckStatus, number> = { pass: 0, warn: 0, fail: 0, skip: 0 };
  for (const check of checks) summary[check.status] += 1;
  return { version: 1, ok: summary.fail === 0, summary, checks };
}
