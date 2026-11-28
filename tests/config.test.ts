import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { CREATE_DEFAULTS, createSchema, resolveConfig } from '../src/core/config.js';
import { UsageError } from '../src/lib/errors.js';

const schema = z.object({ a: z.string(), b: z.number() });

describe('resolveConfig', () => {
  it('lets earlier sources win and skips undefined values', () => {
    const config = resolveConfig(schema, { a: 'flag', b: undefined }, { a: 'file', b: 2 }, { a: 'default', b: 3 });
    expect(config).toEqual({ a: 'flag', b: 2 });
  });

  it('reports every invalid key in one usage error', () => {
    expect(() => resolveConfig(schema, { a: 1 })).toThrowError(UsageError);
    expect(() => resolveConfig(schema, { a: 1 })).toThrowError(/a:.*b:/);
  });

  it('fills the create defaults and requires a name', () => {
    expect(resolveConfig(createSchema, { name: 'shop', dir: '/x' }, CREATE_DEFAULTS)).toEqual({
      name: 'shop',
      dir: '/x',
      withCms: false,
      install: true,
      git: true,
    });
    expect(() => resolveConfig(createSchema, { dir: '/x' }, CREATE_DEFAULTS)).toThrowError(/name/);
  });
});
