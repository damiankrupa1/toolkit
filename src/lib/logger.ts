/**
 * Logger with a redaction seam (#3, used by #4).
 *
 * Every message goes through `redact()`, which replaces every registered secret value with `[redacted]`.
 * Secrets are registered by the secrets module the moment they are generated or read. The logger never
 * receives a variable's value on purpose; redaction is the safety net for mistakes (an error message that
 * embeds a URL with a password, for example).
 */

export const REDACTED = '[redacted]';

/** Values shorter than this are not registered: replacing "a" everywhere would mangle every message. */
const MIN_REDACTED_LENGTH = 6;

export interface LogSink {
  out(line: string): void;
  err(line: string): void;
}

export const consoleSink: LogSink = {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
};

export class Logger {
  private readonly secrets = new Set<string>();

  constructor(
    private readonly sink: LogSink = consoleSink,
    private readonly options: { verbose?: boolean; json?: boolean } = {},
  ) {}

  /** Register a value that must never reach the output. */
  registerSecret(value: string | undefined | null): void {
    if (value && value.length >= MIN_REDACTED_LENGTH) this.secrets.add(value);
  }

  redact(text: string): string {
    let result = text;
    // Longest first, so a secret that contains another one is replaced whole.
    for (const secret of [...this.secrets].sort((a, b) => b.length - a.length)) {
      result = result.split(secret).join(REDACTED);
    }
    return result;
  }

  get verbose(): boolean {
    return this.options.verbose === true;
  }

  info(message: string): void {
    this.sink.out(this.redact(message));
  }

  warn(message: string): void {
    this.sink.err(this.redact(`warning: ${message}`));
  }

  error(message: string): void {
    this.sink.err(this.redact(`error: ${message}`));
  }

  debug(message: string): void {
    if (this.options.verbose) this.sink.err(this.redact(`debug: ${message}`));
  }
}
