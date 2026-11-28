import { z } from 'zod';
import { UsageError } from '../lib/errors.js';

/**
 * Configuration resolution (#3): explicit flags win over the project file, which wins over defaults. A source
 * may leave a key `undefined` to mean "not set". The result is validated by one schema, so a typo or a wrong
 * type is reported once, in one place.
 */
export function resolveConfig<T extends z.ZodType>(
  schema: T,
  ...sources: readonly (Record<string, unknown> | undefined)[]
): z.output<T> {
  const merged: Record<string, unknown> = {};
  // Lowest priority first, so later sources overwrite earlier ones.
  for (const source of [...sources].reverse()) {
    if (!source) continue;
    for (const [key, value] of Object.entries(source)) if (value !== undefined) merged[key] = value;
  }
  const parsed = schema.safeParse(merged);
  if (!parsed.success) {
    throw new UsageError(
      parsed.error.issues.map((issue) => `${issue.path.join('.') || 'option'}: ${issue.message}`).join('; '),
    );
  }
  return parsed.data;
}

export const createSchema = z.object({
  name: z.string().min(1, 'a project name is required (shop create <name>)'),
  dir: z.string().min(1),
  withCms: z.boolean(),
  install: z.boolean(),
  git: z.boolean(),
});

export type CreateConfig = z.infer<typeof createSchema>;

export const CREATE_DEFAULTS = { withCms: false, install: true, git: true } as const;
