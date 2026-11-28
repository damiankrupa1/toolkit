import { execa, type Options } from 'execa';
import { ToolkitError } from '../lib/errors.js';

/** Run an external program with a controlled environment and a clear error. Never uses a shell. */
export async function run(
  file: string,
  args: readonly string[],
  options: Options = {},
): Promise<{ stdout: string; stderr: string }> {
  try {
    // `stdin` and `stdio` cannot be combined: only default stdin when the caller did not choose `stdio`.
    const result = await execa(
      file,
      [...args],
      options.stdio === undefined ? { stdin: 'ignore', ...options } : options,
    );
    return { stdout: String(result.stdout ?? ''), stderr: String(result.stderr ?? '') };
  } catch (error) {
    const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
    throw new ToolkitError(`Could not run "${file} ${args.join(' ')}": ${reason}`, {
      hint: `Is "${file}" installed and on your PATH?`,
      cause: error,
    });
  }
}

export async function commandExists(file: string): Promise<boolean> {
  try {
    await execa(file, ['--version'], { stdin: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
