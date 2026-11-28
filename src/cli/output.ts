import type { GenerateResult } from '../core/generate.js';
import type { Logger } from '../lib/logger.js';
import type { SecretResult } from '../modules/secrets/apply.js';
import type { CheckResult, DoctorReport } from '../modules/diagnostics/types.js';

const LABEL: Record<SecretResult['action'], string> = {
  created: 'created',
  kept: 'kept existing',
  'filled-from-pair': 'copied from its pair',
  replaced: 'replaced',
  'must-provide': 'you must provide',
  skipped: 'skipped',
  conflict: 'CONFLICT',
};

/** Names and actions only; a value never reaches this function. */
export function printSecretReport(logger: Logger, results: SecretResult[]): void {
  const interesting = results.filter((entry) => entry.action !== 'must-provide');
  for (const entry of interesting) {
    const notes = [entry.weak ? 'weak value, consider --force' : undefined, entry.detail].filter(Boolean).join('; ');
    logger.info(`  ${entry.service}/${entry.name}: ${LABEL[entry.action]}${notes ? ` (${notes})` : ''}`);
  }
  const missing = results.filter((entry) => entry.action === 'must-provide');
  if (missing.length > 0) {
    const byProvider = new Map<string, string[]>();
    for (const entry of missing)
      byProvider.set(entry.provider ?? 'other', [
        ...(byProvider.get(entry.provider ?? 'other') ?? []),
        `${entry.service}/${entry.name}`,
      ]);
    logger.info('You must provide (never generated):');
    for (const [provider, names] of byProvider) logger.info(`  ${provider}: ${names.join(', ')}`);
  }
  if (results.some((entry) => entry.action === 'conflict')) {
    logger.warn('Some shared secrets differ between services. Run with --force to create one new shared value.');
  }
}

export function printGenerated(logger: Logger, result: GenerateResult, name: string): void {
  logger.info(`\nCreated ${name} in ${result.dir} (${result.services.join(', ')}).`);
  printSecretReport(logger, result.secrets);
  logger.info('\nNext steps are in README.md. Check the setup any time with: shop doctor');
}

const MARK: Record<CheckResult['status'], string> = { pass: 'ok  ', warn: 'warn', fail: 'FAIL', skip: 'skip' };

export function printDoctor(logger: Logger, report: DoctorReport): void {
  for (const check of report.checks) {
    logger.info(`[${MARK[check.status]}] ${check.message}`);
    if (check.fix && check.status !== 'pass') logger.info(`       -> ${check.fix}`);
  }
  const { pass, warn, fail, skip } = report.summary;
  logger.info(`\n${pass} passed, ${warn} warnings, ${fail} failed, ${skip} skipped.`);
}
