import { appendFile, readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { globToRegExp } from '../../lib/glob.js';

/**
 * Is `relativePath` ignored by the `.gitignore` files between `root` and the file's directory? A small
 * matcher on purpose: it understands plain names, `*` and `?` globs, a leading `/`, and `!` negation, which
 * covers how env files are ignored in practice. When git itself is available, `git check-ignore` is the
 * authority; this works before `git init`, which is when the generators run.
 */
export async function isIgnored(root: string, relativePath: string): Promise<boolean> {
  const absolute = resolve(root, relativePath);
  let ignored = false;
  const directories: string[] = [];
  for (let dir = dirname(absolute); ; dir = dirname(dir)) {
    directories.unshift(dir);
    if (dir === resolve(root) || dirname(dir) === dir) break;
  }
  for (const dir of directories) {
    let text: string;
    try {
      text = await readFile(join(dir, '.gitignore'), 'utf8');
    } catch {
      continue;
    }
    const target = relative(dir, absolute).split(sep).join('/');
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const negated = line.startsWith('!');
      const pattern = negated ? line.slice(1) : line;
      if (matches(pattern, target)) ignored = !negated;
    }
  }
  return ignored;
}

function matches(pattern: string, target: string): boolean {
  const anchored = pattern.startsWith('/') || pattern.slice(0, -1).includes('/');
  const body = pattern.replace(/^\//, '').replace(/\/$/, '');
  return globToRegExp(body, anchored).test(target);
}

/** Add `.env` to the `.gitignore` in `dir` (creating it), keeping `.env.example` tracked. */
export async function addEnvToGitignore(dir: string): Promise<void> {
  await appendFile(
    join(dir, '.gitignore'),
    '\n# Secrets: never commit real environment files\n.env\n.env.*\n!.env.example\n',
  );
}
