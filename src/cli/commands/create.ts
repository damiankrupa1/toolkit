import { generateProject } from '../../core/generate.js';
import type { CreateConfig } from '../../core/config.js';
import type { CliDeps } from '../program.js';
import { printGenerated } from '../output.js';

export async function createProject(deps: CliDeps, type: 'shop' | 'cms', config: CreateConfig): Promise<void> {
  const result = await generateProject({
    dir: config.dir,
    name: config.name,
    type,
    withCms: type === 'shop' && config.withCms,
    install: config.install,
    git: config.git,
    logger: deps.logger,
    toolkitVersion: deps.version,
  });
  printGenerated(deps.logger, result, config.name);
}
