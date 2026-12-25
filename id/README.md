# ID

The sign-in and account site of the Cyber&nbsp;ICE&nbsp;Box platform. People create an account, sign in, reset a
password and manage their profile here. The other platform sites send visitors here to authenticate.

## Where it sits

| Question | Answer |
|---|---|
| Who uses it | Every person with a platform account |
| Backend | The platform API at `api.<DOMAIN>` (accounts, sessions, profile) |
| Build output | Static export in `out/`, served by nginx. No Node server at runtime |
| Dev port | 3001 |

## What it does

| Route | Page |
|---|---|
| `/` | Redirects a signed-in visitor to the profile and everyone else to sign-in |
| `/sign-in` | Sign in with email and password, a passkey or Google |
| `/sign-in/second-step` | The second step of a sign-in with two-step verification: authenticator code, passkey or a one-time recovery code |
| `/sign-up` | Create an account (email or Google) |
| `/confirm-email` | Confirm an email address from the link in the message |
| `/confirm-second-factor` | Confirm the first second factor of a super administrator from the link in the message |
| `/forgot-password`, `/reset-password` | Ask for and complete a password reset |
| `/google-link` | Confirm the account when signing in with Google |
| `/setup` | Finish sign-up from a token link |
| `/profile` | Profile and photo, email, password, passkeys, two-step verification (authenticator app, recovery codes), linked Google account, privacy |
| `/step-up?return_to=` | Confirm it is you for 5 minutes (passkey, authenticator code, or the password without a second factor), then go back |
| `/sign-out` | End the session |

Sign-up and sign-in forms are protected by a captcha (reCAPTCHA v3 or Cloudflare Turnstile, chosen in the config).
Text is Ukrainian by default, with English available. The language is fixed at build time: the export holds the Ukrainian
pages at the root and the English ones under `/en`. A visitor switches in the page footer or the account menu; the choice
is kept in the `cib_lang` cookie of the base domain, shared with the other sites, and the browser language is not guessed.
A switch changes the texts in place, without loading the page: the other catalog is a chunk fetched on demand, and the
address stays. On the next load the cookie wins over the address. In components take `t` from `useT()`, and keep a text
that outlives a render as a key or a function (`useTextState`, `deferText`).

## Run it locally

Tools are pinned in `mise.toml`: `mise install` puts Node.js in place, `mise tasks` lists the commands. You need a running platform backend; the site derives its API host from the base
domain.

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3001
```

## Configure

`NEXT_PUBLIC_*` values are inlined at build time. The container image substitutes them at start, so one image serves
any environment. A missing required value fails the build or the container start; there are no fallbacks.

- `.env.example` is the template; it lists every value with a comment.
- `NEXT_PUBLIC_DOMAIN` is the only host input. The API, the other sites and the shared cookies derive from it.
- `npm run check:cfg` builds the way the Dockerfile does and checks that every placeholder survives in the bundle.
- An optional value left empty hides what needs it. Installation and captcha values:

| Variable | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_MAIN_SITE_URL` | no | `https://` URL of the main site. Set: the logo leads there. Empty: the logo leads to `/` of this site. |
| `NEXT_PUBLIC_TERMS_URL` | no | `https://` URL of the Terms. Empty: no link. |
| `NEXT_PUBLIC_PRIVACY_URL` | no | `https://` URL of the Privacy Policy. Empty: no link. |
| `NEXT_PUBLIC_COOKIES_URL` | no | `https://` URL of the Cookie Policy. Empty: no link in the cookie banner. |
| `NEXT_PUBLIC_SHOW_ICE_DEPARTMENT_SUPPORT` | no | `true` shows the department support line in the sign-in panel footer. Default `false`. |
| `NEXT_PUBLIC_CAPTCHA_PROVIDER` | yes | `turnstile`, `recaptcha` or `none` (local development). Must match the backend. |
| `NEXT_PUBLIC_CAPTCHA_SITE_KEY` | unless provider is `none` | Public site key of the provider. |
| `NEXT_PUBLIC_RECAPTCHA_PROJECT` | no | Google Cloud project id. Non-empty switches `recaptcha` to Enterprise; must match the backend mode. |

## Development commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Production build of both languages, static export to `out/` (English in `out/en/`) |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | Playwright tests in `e2e/` |
| `npm run check:cfg` | Checks that config placeholders survive the build and the English export holds no Ukrainian |
| `npm run check:ds` | Fails if a copied design-system file was edited by hand |
| `npm run sync:errors` | Adds new backend error codes to `messages/errors.*.json` (reads `../backend/error-catalog`) |

`scripts/test-nginx-tls.sh` checks the container's TLS and client-certificate modes (needs Docker).

## Rules for changes

- Every user-visible string goes through `messages/uk.json` and `messages/en.json` and `t("key", { vars })`. Add each
  key to both files.
- Loading states use the crest loader, never a generic spinner.
- Field errors appear next to their field.

## Container

The image serves the export with nginx: plain HTTP on 8080, a health listener on 8081 (`/healthz` only), and TLS on
8443 when `/tls/tls.crt` and `/tls/tls.key` are mounted. Client certificates are required when `/aop/ca.crt` is
mounted. The config is in `deploy/nginx/`; `deploy/nginx-entrypoint.sh` validates the environment and fails the start
on a bad combination. At start, `deploy/csp.sh` hashes the inline scripts and writes the Content Security Policy
header.

## Static hosting on Cloudflare Workers

The export can also be served as Workers static assets (`wrangler.jsonc`, no Worker code). Build with the values of the
installation, then `mise run cloudflare:assets` (or both in one: `mise run cloudflare:build`): it puts the Content Security
Policy into every page and writes `out/_headers` and `out/version.json`. `mise run cloudflare:dev` serves the result locally.
`NEXT_PUBLIC_CAPTCHA_PROVIDER` must be set (`turnstile`, `recaptcha` or `none`), as in the container.

With Workers Builds (the repository connected to Cloudflare) the build command is `npm run cloudflare:build`, the deploy
command `npm run cloudflare:deploy`, and the build variables are those of the installation plus `NODE_VERSION`. That build
deploys only the newest release; `ALLOW_UNRELEASED=1` lifts this for a trial or staging branch. A second Worker for staging uses
`npm run cloudflare:deploy -- --env staging`. The account, the token and the domain are not part of this repository.

## Contributing and licence

Branches, checks and releases are the same for all parts: [CONTRIBUTING.md](../CONTRIBUTING.md). Licence: [Apache 2.0](../LICENSE).
