# Secret catalog

The catalog lives in code as data: [`src/modules/secrets/catalog.ts`](../src/modules/secrets/catalog.ts). A test checks that every variable below is listed here. Generated values are 32 random bytes from Node's `crypto.randomBytes`, hex encoded (64 characters), unless noted.

**Kinds:** _generated_ (created by `shop`), _external_ (a third party's credential: `shop` only asks for it), _created in CMS_ (a document in Payload's admin).

**Shared:** variables in one group hold the same value in two services. They are generated once and written to both `.env` files. A group is generated only when it makes sense: the SSO pair needs both the backend and the CMS in the project; the preview secret is generated whenever the CMS is, and copied to the storefront when there is one.

| Service    | Variable                             | Kind              | Shared with                              | Notes                                                                                      |
| ---------- | ------------------------------------ | ----------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------ |
| backend    | `JWT_SECRET`                         | generated         |                                          | Signs Medusa auth tokens. The starter ships `supersecret`; it is never copied.             |
| backend    | `COOKIE_SECRET`                      | generated         |                                          | Signs Medusa session cookies.                                                              |
| backend    | `PAYLOAD_SSO_SECRET`                 | generated         | cms `MEDUSA_SSO_SECRET`                  | Empty keeps the CMS embed off.                                                             |
| backend    | `STRIPE_API_KEY`                     | external (Stripe) |                                          |                                                                                            |
| backend    | `INPOST_API_TOKEN`                   | external (InPost) |                                          | The InPost provider refuses to boot without it.                                            |
| backend    | `INPOST_ORGANIZATION_ID`             | external (InPost) |                                          |                                                                                            |
| backend    | `S3_ACCESS_KEY_ID`                   | external (S3)     |                                          | Without `S3_*`, files stay on local disk.                                                  |
| backend    | `S3_SECRET_ACCESS_KEY`               | external (S3)     |                                          |                                                                                            |
| storefront | `NUXT_PAYLOAD_PREVIEW_SECRET`        | generated         | cms `PREVIEW_SECRET`                     | At least 32 characters (the storefront enforces it).                                       |
| storefront | `NUXT_PAYLOAD_PREVIEW_API_KEY`       | created in CMS    |                                          | API key of a "Service Users" document. Not generated; `doctor` warns while it is empty.    |
| storefront | `NUXT_PUBLIC_STRIPE_KEY`             | external (Stripe) |                                          | Publishable key.                                                                           |
| storefront | `NUXT_PUBLIC_INPOST_GEOWIDGET_TOKEN` | external (InPost) |                                          |                                                                                            |
| storefront | `SENTRY_AUTH_TOKEN`                  | external (Sentry) |                                          | Build-time; keep it in CI secrets.                                                         |
| cms        | `PAYLOAD_SECRET`                     | generated         |                                          | Derives encryption and API-key hashing. **Changing it invalidates sessions and API keys.** |
| cms        | `MEDUSA_SSO_SECRET`                  | generated         | backend `PAYLOAD_SSO_SECRET`             | Only used when the CMS is embedded in the Medusa admin.                                    |
| cms        | `PREVIEW_SECRET`                     | generated         | storefront `NUXT_PAYLOAD_PREVIEW_SECRET` |                                                                                            |
| cms        | `NEWSLETTER_SUBMIT_TOKEN`            | generated         |                                          | The storefront does not read it yet in the pinned commit.                                  |
| cms        | `NEWSLETTER_DISCOUNT_SECRET`         | generated         |                                          | Likewise not read by the pinned storefront or backend.                                     |
| cms        | `S3_ACCESS_KEY_ID`                   | external (S3)     |                                          | Without `S3_*`, uploads stay on local disk.                                                |
| cms        | `S3_SECRET_ACCESS_KEY`               | external (S3)     |                                          |                                                                                            |
| cms        | `SENTRY_DSN`                         | external (Sentry) |                                          |                                                                                            |
| cms        | `SENTRY_AUTH_TOKEN`                  | external (Sentry) |                                          | Build-time.                                                                                |

## Rules

- Existing values are never replaced silently: a second run reports "kept existing". `--force` replaces generated secrets after a yes (asked once, naming the variables); without a terminal `--force` is the yes.
- A weak existing value (`supersecret`, `changeme`, shorter than the minimum) is reported, not replaced.
- `.env` files are written with mode `0600`, and only when `.env` is git-ignored (`--fix-gitignore` adds the entry; otherwise the command refuses).
- Values never reach the output: commands print variable names and what was done. The logger additionally replaces every secret it knows with `[redacted]`.
- Third-party credentials are listed under "You must provide" with the provider and are never generated.
- Where the length/format requirement was not verified in the starters, 32 random bytes hex is used, as the starters' own `.env` comments recommend (`openssl rand -hex 32`). Only the preview secret's 32-character minimum is enforced in code.
