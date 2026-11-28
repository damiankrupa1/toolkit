import { chmod, readFile, writeFile } from 'node:fs/promises';

/**
 * A minimal `.env` editor that keeps everything it does not touch byte for byte (comments, blank lines,
 * order, `export` prefixes). Values are never expanded or evaluated.
 */

type Line = { kind: 'other'; raw: string } | { kind: 'var'; raw: string; key: string; value: string };

const VAR_LINE = /^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_]*)(\s*=\s*)(.*)$/;

function unquote(raw: string): string {
  const value = raw.trim();
  if (value.length >= 2) {
    const first = value[0];
    if ((first === '"' || first === "'") && value.endsWith(first)) return value.slice(1, -1);
  }
  // An unquoted value ends at an inline comment (" #").
  const comment = value.search(/\s#/);
  return comment === -1 ? value : value.slice(0, comment).trimEnd();
}

/** A value that is safe to write unquoted is written as is; anything else is double-quoted. */
function format(value: string): string {
  return /^[A-Za-z0-9_@%+=:,./-]*$/.test(value) ? value : `"${value.replace(/(["\\])/g, '\\$1')}"`;
}

export class EnvFile {
  private lines: Line[];

  private constructor(lines: Line[]) {
    this.lines = lines;
  }

  static parse(text: string): EnvFile {
    const lines = text.split('\n').map((raw): Line => {
      const match = VAR_LINE.exec(raw);
      if (!match || raw.trimStart().startsWith('#')) return { kind: 'other', raw };
      return { kind: 'var', raw, key: match[2]!, value: unquote(match[4]!) };
    });
    return new EnvFile(lines);
  }

  static async read(path: string): Promise<EnvFile> {
    return EnvFile.parse(await readFile(path, 'utf8'));
  }

  get(key: string): string | undefined {
    for (const line of this.lines) if (line.kind === 'var' && line.key === key) return line.value;
    return undefined;
  }

  has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  keys(): string[] {
    return this.lines.flatMap((line) => (line.kind === 'var' ? [line.key] : []));
  }

  /** Set a variable: edit its line in place, or append it (with an optional comment) when it is missing. */
  set(key: string, value: string, comment?: string): void {
    for (const [index, line] of this.lines.entries()) {
      if (line.kind !== 'var' || line.key !== key) continue;
      const match = VAR_LINE.exec(line.raw)!;
      this.lines[index] = { kind: 'var', raw: `${match[1]}${key}${match[3]}${format(value)}`, key, value };
      return;
    }
    this.append(key, value, comment);
  }

  /** Append a variable that is not in the file yet. Does nothing when it is. */
  append(key: string, value: string, comment?: string): void {
    if (this.has(key)) return;
    // Keep the file ending with a single newline (the last element of `lines` is the empty string after it).
    const last = this.lines.at(-1);
    const trailingEmpty = last?.kind === 'other' && last.raw === '';
    if (trailingEmpty) this.lines.pop();
    if (this.lines.length > 0) this.lines.push({ kind: 'other', raw: '' });
    if (comment) for (const text of comment.split('\n')) this.lines.push({ kind: 'other', raw: `# ${text}` });
    this.lines.push({ kind: 'var', raw: `${key}=${format(value)}`, key, value });
    this.lines.push({ kind: 'other', raw: '' });
  }

  toString(): string {
    return this.lines.map((line) => line.raw).join('\n');
  }

  /** Write the file with mode 0600 (also when it already existed with a wider mode). */
  async write(path: string): Promise<void> {
    await writeFile(path, this.toString(), { mode: 0o600 });
    await chmod(path, 0o600);
  }
}
