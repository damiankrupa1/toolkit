import { describe, expect, it } from 'vitest';
import { matchesAny } from '../src/lib/glob.js';

describe('matchesAny', () => {
  it('matches a bare name at any depth and everything below a directory', () => {
    expect(matchesAny('.git/config', ['.git'])).toBe(true);
    expect(matchesAny('apps/x/.git', ['.git'])).toBe(true);
    expect(matchesAny('src/app.ts', ['.git'])).toBe(false);
  });

  it('anchors patterns that contain a slash', () => {
    expect(matchesAny('docs/a.md', ['docs/*.md'])).toBe(true);
    expect(matchesAny('x/docs/a.md', ['docs/*.md'])).toBe(false);
    expect(matchesAny('docs/a/b.md', ['docs/**'])).toBe(true);
  });

  it('does not treat a dot as a wildcard', () => {
    expect(matchesAny('README-md', ['README.md'])).toBe(false);
    expect(matchesAny('README.md', ['README.md'])).toBe(true);
  });
});
