import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EnvFile } from '../src/modules/secrets/env-file.js';
import { tempDir } from './helpers.js';

const SAMPLE = `# Database
DATABASE_URL=postgres://u:p@localhost/db   

# Secret, generate with openssl
export JWT_SECRET=supersecret
QUOTED="has space"
WITH_COMMENT=value # inline note
`;

describe('EnvFile', () => {
  it('round-trips an untouched file byte for byte', () => {
    expect(EnvFile.parse(SAMPLE).toString()).toBe(SAMPLE);
  });

  it('reads values without expanding or evaluating them', () => {
    const env = EnvFile.parse('A=$HOME\nB=`id`\nC="x y"\nD=v # c\n');
    expect(env.get('A')).toBe('$HOME');
    expect(env.get('B')).toBe('`id`');
    expect(env.get('C')).toBe('x y');
    expect(env.get('D')).toBe('v');
  });

  it('edits one line in place and keeps comments, order and the export prefix', () => {
    const env = EnvFile.parse(SAMPLE);
    env.set('JWT_SECRET', 'abc123');
    expect(env.toString()).toBe(SAMPLE.replace('supersecret', 'abc123'));
  });

  it('appends a missing variable with its comment and one trailing newline', () => {
    const env = EnvFile.parse('A=1\n');
    env.set('B', '2', 'what B does');
    expect(env.toString()).toBe('A=1\n\n# what B does\nB=2\n');
  });

  it('quotes values that are not safe unquoted', () => {
    const env = EnvFile.parse('A=\n');
    env.set('A', 'has space "and" quotes');
    expect(env.toString()).toBe('A="has space \\"and\\" quotes"\n');
  });

  it('ignores commented-out variables', () => {
    expect(EnvFile.parse('# A=1\n').has('A')).toBe(false);
  });

  it('writes the file with mode 0600, also over an existing wider mode', async () => {
    const dir = tempDir();
    const path = join(dir, '.env');
    writeFileSync(path, 'A=1\n', { mode: 0o644 });
    const env = await EnvFile.read(path);
    env.set('A', '2');
    await env.write(path);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readFileSync(path, 'utf8')).toBe('A=2\n');
  });
});
