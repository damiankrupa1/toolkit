/**
 * Interactive questions. Every prompt has a flag; `isInteractive` is false for `--yes`, in CI and without a
 * terminal, and then the answer must come from the flag or the command fails with a usage error. The prompt
 * library is loaded only when a question is actually asked, which keeps `--help` fast.
 */
export interface Prompter {
  interactive: boolean;
  input(message: string): Promise<string>;
  confirm(message: string): Promise<boolean>;
}

export function createPrompter(options: { yes?: boolean } = {}): Prompter {
  const interactive = !options.yes && !process.env.CI && Boolean(process.stdin.isTTY && process.stdout.isTTY);
  return {
    interactive,
    async input(message) {
      const { input } = await import('@inquirer/prompts');
      return input({ message });
    },
    async confirm(message) {
      const { confirm } = await import('@inquirer/prompts');
      return confirm({ message, default: false });
    },
  };
}
