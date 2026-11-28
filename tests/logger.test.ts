import { describe, expect, it } from 'vitest';
import { REDACTED } from '../src/lib/logger.js';
import { captureLogger } from './helpers.js';

describe('logger redaction', () => {
  it('prints the redaction, not a registered secret, on every level', () => {
    const { logger, output } = captureLogger({ verbose: true });
    logger.registerSecret('s3cr3t-value-123');
    logger.info('token is s3cr3t-value-123');
    logger.warn('weak s3cr3t-value-123');
    logger.error('failed with s3cr3t-value-123');
    logger.debug('postgres://u:s3cr3t-value-123@host/db');
    expect(output()).not.toContain('s3cr3t-value-123');
    expect(output()).toContain(REDACTED);
  });

  it('redacts a secret that contains another registered secret as a whole', () => {
    const { logger, output } = captureLogger();
    logger.registerSecret('abcdef');
    logger.registerSecret('abcdef-and-more');
    logger.info('x abcdef-and-more y');
    expect(output()).toBe(`x ${REDACTED} y`);
  });

  it('ignores values too short to be a secret instead of mangling messages', () => {
    const { logger, output } = captureLogger();
    logger.registerSecret('a');
    logger.info('a banana');
    expect(output()).toBe('a banana');
  });

  it('does not print debug output without --verbose', () => {
    const { logger, output } = captureLogger();
    logger.debug('hidden');
    expect(output()).toBe('');
  });
});
