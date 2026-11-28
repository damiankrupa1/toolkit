import type { ServiceId } from '../../modules/secrets/catalog.js';

/**
 * The template manifest (decision 0001): which commit of which starter repository each service is generated
 * from, what is left out, and the structured edits applied. Bumping a pin is a reviewed change; it is also
 * the moment to run the generated-project checks.
 *
 * Pins were taken from the default branch on 2026-11-28.
 */

export interface TemplateContext {
  /** Project name, already validated (lowercase letters, digits, dashes). */
  projectName: string;
  /** Local development ports of every service in the project. */
  ports: Record<ServiceId, number>;
}

export interface TemplateComponent {
  id: ServiceId;
  repo: string;
  /** Full commit SHA. Never a branch: a generated project must be reproducible. */
  commit: string;
  /** Directory of the starter repository that holds this service. */
  subdir: string;
  /** Paths (see `lib/glob.ts`) that are not copied. */
  exclude: readonly string[];
  /** Files renamed on copy, `from` -> `to`, relative to the service directory. */
  rename: Readonly<Record<string, string>>;
  /** Edits to the service's `package.json`. */
  packageJson: (context: TemplateContext) => {
    name: string;
    description: string;
    removeScripts: readonly string[];
    setScripts: Readonly<Record<string, string>>;
  };
}

export const COMPONENTS: Readonly<Record<ServiceId, TemplateComponent>> = {
  storefront: {
    id: 'storefront',
    repo: 'https://github.com/damiankrupa1/nuxtMedusa.git',
    commit: '6d1d1576195d50b1ecffa83a0093594cc2a33517',
    subdir: '.',
    exclude: [
      '.git',
      '.github',
      // Agent skills and notes of the starter's own workflow, not part of a new project.
      '.claude',
      'CLAUDE.md',
      // The starter's README describes the demo shop ("Fashion Store"), not the generated one.
      'README.md',
      // Git hooks need a git repository inside the service directory; the project root is the repository.
      '.husky',
      'LICENCE',
    ],
    rename: { '.env.template': '.env.example' },
    packageJson: ({ projectName, ports }) => ({
      name: `${projectName}-storefront`,
      description: `Storefront of ${projectName} (Nuxt + Medusa).`,
      removeScripts: ['prepare'],
      setScripts: { dev: `nuxt dev --port ${ports.storefront}` },
    }),
  },
  backend: {
    id: 'backend',
    repo: 'https://github.com/damiankrupa1/medusaDemo.git',
    commit: 'feaf5451b447838140a781570046da5ef3693b3b',
    subdir: 'apps/backend',
    exclude: ['.git', 'README.md'],
    rename: { '.env.template': '.env.example' },
    packageJson: ({ projectName }) => ({
      name: `${projectName}-backend`,
      description: `Medusa backend of ${projectName}.`,
      removeScripts: [],
      setScripts: {},
    }),
  },
  cms: {
    id: 'cms',
    repo: 'https://github.com/damiankrupa1/simple-landing-page-nuxt.git',
    commit: 'c609495169a60435f654749f28ab4a83dfc1dd94',
    subdir: 'payload-cms',
    // The starter's own docker-compose.yml is replaced by the generated one at the project root.
    exclude: ['.git', '.vscode', '.yarnrc', 'README.md', 'docker-compose.yml'],
    rename: {},
    packageJson: ({ projectName, ports }) => ({
      name: `${projectName}-cms`,
      description: `Payload CMS of ${projectName}.`,
      removeScripts: [],
      setScripts: {
        dev: `cross-env NODE_OPTIONS=--no-deprecation next dev -p ${ports.cms}`,
        start: `cross-env NODE_OPTIONS=--no-deprecation next start -p ${ports.cms}`,
      },
    }),
  },
};

/** Environment override for tests and forks: `SHOP_TEMPLATE_<ID>_REPO` and `SHOP_TEMPLATE_<ID>_COMMIT`. */
export function resolveSource(
  component: TemplateComponent,
  env: NodeJS.ProcessEnv = process.env,
): { repo: string; commit: string } {
  const key = component.id.toUpperCase();
  return {
    repo: env[`SHOP_TEMPLATE_${key}_REPO`] || component.repo,
    commit: env[`SHOP_TEMPLATE_${key}_COMMIT`] || component.commit,
  };
}
