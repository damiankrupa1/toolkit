import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../process.js';
import { ToolkitError } from '../../lib/errors.js';

/**
 * Fetch exactly one commit of a repository (shallow, no history, no branches) into a fresh temporary
 * directory and check it out. Returns the directory and a cleanup function.
 */
export async function fetchCommit(
  repo: string,
  commit: string,
): Promise<{ dir: string; cleanup: () => Promise<void> }> {
  if (!/^[0-9a-f]{7,40}$/.test(commit)) {
    throw new ToolkitError(`"${commit}" is not a commit SHA. Templates are pinned to commits, never branches.`);
  }
  const dir = await mkdtemp(join(tmpdir(), 'shop-template-'));
  const cleanup = () => rm(dir, { recursive: true, force: true });
  try {
    // A hook or config in the environment must not change what is fetched or run.
    const env = { GIT_TERMINAL_PROMPT: '0' };
    await run('git', ['init', '--quiet', dir], { env });
    await run('git', ['-C', dir, 'fetch', '--quiet', '--depth', '1', repo, commit], { env });
    await run('git', ['-C', dir, '-c', 'advice.detachedHead=false', 'checkout', '--quiet', '--detach', 'FETCH_HEAD'], {
      env,
    });
    return { dir, cleanup };
  } catch (error) {
    await cleanup();
    if (error instanceof ToolkitError) {
      throw new ToolkitError(`Could not fetch template ${commit.slice(0, 7)} from ${repo}.`, {
        hint: 'Check your network connection and that the repository is reachable.',
        cause: error,
      });
    }
    throw error;
  }
}
