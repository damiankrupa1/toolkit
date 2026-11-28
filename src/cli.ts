#!/usr/bin/env node
import { CommanderError } from 'commander';
import { buildProgram } from './cli/program.js';
import { ExitCode, ToolkitError } from './lib/errors.js';
import { Logger } from './lib/logger.js';
import { createPrompter } from './lib/prompts.js';
import { VERSION } from './version.js';

export async function main(argv: readonly string[]): Promise<number> {
  const verbose = argv.includes('--verbose');
  const logger = new Logger(undefined, { verbose });
  let exitCode: number = ExitCode.Ok;
  const program = buildProgram({
    logger,
    prompter: createPrompter({ yes: argv.includes('--yes') || argv.includes('-y') }),
    cwd: process.cwd(),
    version: VERSION,
    setExitCode: (code) => {
      exitCode = code;
    },
  });
  try {
    await program.parseAsync([...argv], { from: 'user' });
    return exitCode;
  } catch (error) {
    if (error instanceof CommanderError) {
      // --help and --version exit with 0; a usage mistake with 2. Commander already printed the message.
      return error.exitCode === 0 ? ExitCode.Ok : ExitCode.Usage;
    }
    if (error instanceof ToolkitError) {
      logger.error(error.message);
      if (error.hint) logger.info(`hint: ${error.hint}`);
      return error.exitCode;
    }
    logger.error(error instanceof Error ? error.message : String(error));
    if (verbose && error instanceof Error && error.stack) logger.debug(error.stack);
    return ExitCode.Failure;
  }
}

process.exitCode = await main(process.argv.slice(2));
