/** Process exit codes. Kept small and stable: scripts may depend on them. */
export const ExitCode = {
  Ok: 0,
  Failure: 1,
  Usage: 2,
  /** `shop doctor` found at least one failing check. */
  DoctorFailed: 3,
} as const;

export type ExitCodeValue = (typeof ExitCode)[keyof typeof ExitCode];

/** An error whose message is safe and useful to show to the user as is. */
export class ToolkitError extends Error {
  readonly exitCode: ExitCodeValue;
  /** One concrete next step for the user, printed under the message. */
  readonly hint: string | undefined;

  constructor(message: string, options: { exitCode?: ExitCodeValue; hint?: string; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'ToolkitError';
    this.exitCode = options.exitCode ?? ExitCode.Failure;
    this.hint = options.hint;
  }
}

export class UsageError extends ToolkitError {
  constructor(message: string, hint?: string) {
    super(message, { exitCode: ExitCode.Usage, ...(hint === undefined ? {} : { hint }) });
    this.name = 'UsageError';
  }
}
