import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATALOG } from '../src/modules/secrets/catalog.js';

describe('documentation', () => {
  it('lists every catalog variable in docs/secrets.md', () => {
    const doc = readFileSync(join(import.meta.dirname, '..', 'docs', 'secrets.md'), 'utf8');
    for (const spec of CATALOG) {
      expect(doc, `${spec.service} ${spec.name}`).toMatch(
        new RegExp(`\\|\\s*${spec.service}\\s*\\|\\s*\`${spec.name}\`\\s*\\|`),
      );
    }
  });
});
