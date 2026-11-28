/**
 * Path patterns for the template manifest: `*` matches within one path segment, `**` across segments, and a
 * pattern without a slash matches that name at any depth. A pattern that names a directory matches
 * everything below it. Paths use `/` and are relative to the template root.
 */
export function globToRegExp(pattern: string, anchored: boolean = pattern.includes('/')): RegExp {
  const source = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '<<DOUBLESTAR>>')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/<<DOUBLESTAR>>/g, '.*');
  return new RegExp(anchored ? `^${source}(/.*)?$` : `(^|/)${source}(/.*)?$`);
}

export function matchesAny(path: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => globToRegExp(pattern).test(path));
}
