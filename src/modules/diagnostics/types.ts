import type { ProjectFile } from '../../core/project.js';
import type { EnvFile } from '../secrets/env-file.js';
import type { ServiceId } from '../secrets/catalog.js';

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'skip';

/** One finished check. `message` and `fix` never contain a secret value: only variable names and counts. */
export interface CheckResult {
  id: string;
  status: CheckStatus;
  message: string;
  /** One concrete next step; present on every warn and fail. */
  fix?: string;
}

export interface DoctorContext {
  root: string;
  project: ProjectFile;
  services: { id: ServiceId; dir: string }[];
  /** `.env` per service; `undefined` when the file does not exist. */
  envs: Map<ServiceId, EnvFile | undefined>;
  /** Skip every check that needs the network or a running service. */
  offline: boolean;
  /** Injected so tests need no network. */
  tcpReachable: (host: string, port: number, timeoutMs: number) => Promise<boolean>;
  httpStatus: (url: string, timeoutMs: number) => Promise<number | undefined>;
  nodeVersion: string;
  pnpmVersion: () => Promise<string | undefined>;
}

export interface Check {
  id: string;
  group: 'environment' | 'connectivity';
  run: (context: DoctorContext) => Promise<CheckResult[]>;
}

export interface DoctorReport {
  version: 1;
  ok: boolean;
  summary: Record<CheckStatus, number>;
  checks: CheckResult[];
}
