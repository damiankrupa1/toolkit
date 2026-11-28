import { presentServices, readProject } from '../../core/project.js';
import { applySecrets } from '../../modules/secrets/apply.js';
import type { CliDeps } from '../program.js';
import { printSecretReport } from '../output.js';

export async function generateSecrets(
  deps: CliDeps,
  options: { dir: string; force: boolean; fixGitignore: boolean },
): Promise<void> {
  const project = await readProject(options.dir);
  const { prompter } = deps;
  // `--force` replaces existing secrets. Interactive runs ask first; without a terminal `--force` is the answer.
  const confirm = options.force && prompter.interactive ? (message: string) => prompter.confirm(message) : undefined;
  const results = await applySecrets({
    root: options.dir,
    services: presentServices(project),
    logger: deps.logger,
    force: options.force,
    ...(confirm ? { confirm } : {}),
    fixGitignore: options.fixGitignore,
  });
  printSecretReport(deps.logger, results);
}
