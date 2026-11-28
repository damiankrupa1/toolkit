import { ExitCode } from '../../lib/errors.js';
import { runDoctor } from '../../modules/diagnostics/run.js';
import type { CliDeps } from '../program.js';
import { printDoctor } from '../output.js';

export async function doctor(
  deps: CliDeps,
  options: { dir: string; offline: boolean; json: boolean; only?: string[] },
): Promise<void> {
  const report = await runDoctor({
    root: options.dir,
    offline: options.offline,
    ...(options.only ? { only: options.only } : {}),
  });
  if (options.json) deps.logger.info(JSON.stringify(report, null, 2));
  else printDoctor(deps.logger, report);
  if (!report.ok) deps.setExitCode(ExitCode.DoctorFailed);
}
