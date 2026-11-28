/**
 * The secret catalog (#4): data, not code. One entry per environment variable that carries a secret, links
 * two services, or has to be provided by the user. It was written from the three starters' env templates and
 * from the code that reads the variables (read 2026-11-28, commits pinned in `core/templates/manifest.ts`).
 *
 * Variables that are plain configuration (CORS lists, feature flags) are not here; they stay as the starter's
 * `.env` template has them.
 */

export type ServiceId = 'storefront' | 'backend' | 'cms';

export const SERVICE_IDS: readonly ServiceId[] = ['storefront', 'backend', 'cms'];

export type VarKind =
  /** Created locally by the toolkit with `crypto.randomBytes`. */
  | 'generated'
  /** Credential of a third party: the toolkit only asks for it, never generates it. */
  | 'external'
  /** A document created inside Payload's admin (not an env variable of Payload). */
  | 'created-in-cms';

export interface VarSpec {
  service: ServiceId;
  name: string;
  kind: VarKind;
  /** Random bytes for `generated` variables. The value is the hex encoding, so it is `2 * bytes` characters. */
  bytes?: number;
  /** Shortest acceptable value; a shorter existing value is reported as weak. */
  minLength: number;
  /** Variables of one group hold one and the same value in several services. */
  group?: string;
  /** Provider for `external` variables, shown in "you must provide". */
  provider?: string;
  /** What the variable does, written into `.env.example`. */
  note: string;
}

export interface GroupSpec {
  id: string;
  /** The service that creates the value. */
  owner: ServiceId;
  /**
   * `owner`: generated whenever the owner is in the project, and copied to the other members that are.
   * `all-members`: generated only when every member service is in the project (a half pair is useless).
   */
  generateWhen: 'owner' | 'all-members';
}

export const GROUPS: readonly GroupSpec[] = [
  // Payload `MEDUSA_SSO_SECRET` = Medusa `PAYLOAD_SSO_SECRET`: signs the Medusa admin -> Payload SSO token.
  { id: 'payload-sso', owner: 'cms', generateWhen: 'all-members' },
  // Payload `PREVIEW_SECRET` = storefront `NUXT_PAYLOAD_PREVIEW_SECRET`: signs the draft preview link.
  { id: 'payload-preview', owner: 'cms', generateWhen: 'owner' },
];

const hex32 = { bytes: 32, minLength: 32 } as const;

export const CATALOG: readonly VarSpec[] = [
  // Medusa backend
  { service: 'backend', name: 'JWT_SECRET', kind: 'generated', ...hex32, note: 'Signs Medusa auth tokens.' },
  { service: 'backend', name: 'COOKIE_SECRET', kind: 'generated', ...hex32, note: 'Signs Medusa session cookies.' },
  {
    service: 'backend',
    name: 'PAYLOAD_SSO_SECRET',
    kind: 'generated',
    ...hex32,
    group: 'payload-sso',
    note: 'Shared with the CMS (MEDUSA_SSO_SECRET there). Leave empty to keep the CMS embed off.',
  },
  {
    service: 'backend',
    name: 'STRIPE_API_KEY',
    kind: 'external',
    provider: 'Stripe',
    minLength: 8,
    note: 'Stripe secret key (test mode while developing).',
  },
  {
    service: 'backend',
    name: 'INPOST_API_TOKEN',
    kind: 'external',
    provider: 'InPost',
    minLength: 8,
    note: 'InPost ShipX API token. The InPost provider refuses to boot without it.',
  },
  {
    service: 'backend',
    name: 'INPOST_ORGANIZATION_ID',
    kind: 'external',
    provider: 'InPost',
    minLength: 1,
    note: 'InPost ShipX organization id.',
  },
  {
    service: 'backend',
    name: 'S3_ACCESS_KEY_ID',
    kind: 'external',
    provider: 'S3',
    minLength: 4,
    note: 'S3-compatible storage; without the S3_* variables files stay on local disk.',
  },
  {
    service: 'backend',
    name: 'S3_SECRET_ACCESS_KEY',
    kind: 'external',
    provider: 'S3',
    minLength: 8,
    note: 'S3-compatible storage secret key.',
  },

  // Nuxt storefront
  {
    service: 'storefront',
    name: 'NUXT_PAYLOAD_PREVIEW_SECRET',
    kind: 'generated',
    ...hex32,
    group: 'payload-preview',
    note: 'Shared with the CMS (PREVIEW_SECRET there), at least 32 characters. Leave empty to keep the preview off.',
  },
  {
    service: 'storefront',
    name: 'NUXT_PAYLOAD_PREVIEW_API_KEY',
    kind: 'created-in-cms',
    minLength: 8,
    note: 'API key of a "service-users" document created in the CMS admin (read access to drafts). It is not generated.',
  },
  {
    service: 'storefront',
    name: 'NUXT_PUBLIC_STRIPE_KEY',
    kind: 'external',
    provider: 'Stripe',
    minLength: 8,
    note: 'Stripe publishable key (public by design).',
  },
  {
    service: 'storefront',
    name: 'NUXT_PUBLIC_INPOST_GEOWIDGET_TOKEN',
    kind: 'external',
    provider: 'InPost',
    minLength: 8,
    note: 'InPost Geowidget token for the parcel locker map.',
  },
  {
    service: 'storefront',
    name: 'SENTRY_AUTH_TOKEN',
    kind: 'external',
    provider: 'Sentry',
    minLength: 8,
    note: 'Build-time source map upload token; keep it in CI secrets.',
  },

  // Payload CMS
  {
    service: 'cms',
    name: 'PAYLOAD_SECRET',
    kind: 'generated',
    ...hex32,
    note: 'Derives Payload encryption and API-key hashing. Changing it invalidates sessions and API keys.',
  },
  {
    service: 'cms',
    name: 'MEDUSA_SSO_SECRET',
    kind: 'generated',
    ...hex32,
    group: 'payload-sso',
    note: 'Shared with Medusa (PAYLOAD_SSO_SECRET there). Only used when the CMS is embedded in the Medusa admin.',
  },
  {
    service: 'cms',
    name: 'PREVIEW_SECRET',
    kind: 'generated',
    ...hex32,
    group: 'payload-preview',
    note: 'Shared with the storefront (NUXT_PAYLOAD_PREVIEW_SECRET there). Signs the draft preview link.',
  },
  {
    service: 'cms',
    name: 'NEWSLETTER_SUBMIT_TOKEN',
    kind: 'generated',
    ...hex32,
    note: 'Header token the storefront server sends to create a newsletter sign-up.',
  },
  {
    service: 'cms',
    name: 'NEWSLETTER_DISCOUNT_SECRET',
    kind: 'generated',
    ...hex32,
    note: 'Bearer token the shop sends to validate and redeem newsletter discount codes.',
  },
  {
    service: 'cms',
    name: 'S3_ACCESS_KEY_ID',
    kind: 'external',
    provider: 'S3',
    minLength: 4,
    note: 'Media storage; without the S3_* variables uploads stay on local disk.',
  },
  {
    service: 'cms',
    name: 'S3_SECRET_ACCESS_KEY',
    kind: 'external',
    provider: 'S3',
    minLength: 8,
    note: 'Media storage secret key.',
  },
  {
    service: 'cms',
    name: 'SENTRY_DSN',
    kind: 'external',
    provider: 'Sentry',
    minLength: 8,
    note: 'Error reporting; without it errors are only logged.',
  },
  {
    service: 'cms',
    name: 'SENTRY_AUTH_TOKEN',
    kind: 'external',
    provider: 'Sentry',
    minLength: 8,
    note: 'Build-time source map upload token; set it as a build secret, never commit it.',
  },
];

/** Values that ship as placeholders in the starters and must never count as a real secret. */
export const WEAK_VALUES: ReadonlySet<string> = new Set([
  'supersecret',
  'secret',
  'changeme',
  'change-me',
  'password',
  'test',
  'example',
]);

/** Sample values the starters ship for third-party credentials; they count as "not provided". */
export const PLACEHOLDER_PATTERN = /your[_-]|changeme|^<.*>$/i;

export function specsFor(service: ServiceId): VarSpec[] {
  return CATALOG.filter((spec) => spec.service === service);
}

export function findSpec(service: ServiceId, name: string): VarSpec | undefined {
  return CATALOG.find((spec) => spec.service === service && spec.name === name);
}

export function groupMembers(groupId: string): VarSpec[] {
  return CATALOG.filter((spec) => spec.group === groupId);
}

export function groupSpec(groupId: string): GroupSpec {
  const group = GROUPS.find((candidate) => candidate.id === groupId);
  if (!group) throw new Error(`Unknown secret group "${groupId}"`);
  return group;
}

export function isWeak(spec: VarSpec, value: string): boolean {
  return WEAK_VALUES.has(value.trim().toLowerCase()) || value.length < spec.minLength;
}
