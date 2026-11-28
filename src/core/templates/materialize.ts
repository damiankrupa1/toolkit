import { cp, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { matchesAny } from '../../lib/glob.js';
import type { TemplateComponent, TemplateContext } from './manifest.js';

/** Every file below `root` (relative, `/` separated), skipping what the component excludes. */
export async function listFiles(root: string, exclude: readonly string[]): Promise<string[]> {
  const files: string[] = [];
  async function walk(dir: string): Promise<void> {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const absolute = join(dir, entry.name);
      const path = relative(root, absolute).split(sep).join('/');
      if (matchesAny(path, exclude)) continue;
      if (entry.isDirectory()) await walk(absolute);
      else if (entry.isFile()) files.push(path);
    }
  }
  await walk(root);
  return files.sort();
}

/**
 * Copy one service from a checked-out starter into `target`: allowed files only, renames, then the
 * structured `package.json` edits. Returns the files written (relative to `target`).
 */
export async function materialize(
  component: TemplateComponent,
  checkout: string,
  target: string,
  context: TemplateContext,
): Promise<string[]> {
  const source = join(checkout, component.subdir);
  try {
    if (!(await stat(source)).isDirectory()) throw new Error('not a directory');
  } catch {
    throw new Error(`Template ${component.id}: directory "${component.subdir}" does not exist at the pinned commit`);
  }

  const files = await listFiles(source, component.exclude);
  await mkdir(target, { recursive: true });
  const written: string[] = [];
  for (const file of files) {
    const destination = component.rename[file] ?? file;
    const destinationPath = join(target, destination);
    await mkdir(join(destinationPath, '..'), { recursive: true });
    await cp(join(source, file), destinationPath);
    written.push(destination);
  }

  if (written.includes('package.json')) await editPackageJson(join(target, 'package.json'), component, context);
  return written.sort();
}

async function editPackageJson(path: string, component: TemplateComponent, context: TemplateContext): Promise<void> {
  const pkg = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown> & {
    scripts?: Record<string, string>;
  };
  const edit = component.packageJson(context);
  pkg.name = edit.name;
  pkg.description = edit.description;
  delete pkg.author;
  delete pkg.keywords;
  const scripts = { ...(pkg.scripts ?? {}), ...edit.setScripts };
  for (const name of edit.removeScripts) delete scripts[name];
  if (pkg.scripts) pkg.scripts = scripts;
  await writeFile(path, `${JSON.stringify(pkg, null, 2)}\n`);
}
