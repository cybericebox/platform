import type { NextConfig } from "next"
import { urlSettingError } from "./src/lib/settingRules.ts"

// Static export for the admin portal.
// One base domain: NEXT_PUBLIC_DOMAIN is the only host input and every host derives from it (src/**/hosts.ts, deploy/base-domain.sh; the daemon and
// the infrastructure renderer share the rule and tests/base-domain-vectors.json). The Docker build bakes a placeholder for it.
const DOMAIN = process.env.NEXT_PUBLIC_DOMAIN ?? ""
if (!DOMAIN) throw new Error("NEXT_PUBLIC_DOMAIN is required")
if (DOMAIN !== "__NEXT_PUBLIC_DOMAIN__" && (DOMAIN.length > 253 || !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/.test(DOMAIN))) {
  throw new Error(`NEXT_PUBLIC_DOMAIN must be a bare lowercase host name (no scheme, port or path), got: ${DOMAIN}`)
}
const PLATFORM_HOSTS = [DOMAIN, `api.${DOMAIN}`, `id.${DOMAIN}`, `admin.${DOMAIN}`, `exercises.${DOMAIN}`]

// Every host comes from env; a missing one fails the build (and `next dev`).
const REQUIRED = [
  "NEXT_PUBLIC_SUPPORT_EMAIL",
]
const missing = REQUIRED.filter((name) => !process.env[name]?.trim())
if (missing.length) throw new Error(`Missing required env: ${missing.join(", ")}`)

// Optional installation settings (src/lib/settings.ts): empty or unset = not shown; a set value must follow the one rule (deploy/cfg-check.sh,
// tests/cfg-vectors.json). The image build bakes placeholders, which are not checked here: the entrypoint checks the real values.
const settingProblems = ["NEXT_PUBLIC_MAIN_SITE_URL", "NEXT_PUBLIC_COOKIES_URL", "NEXT_PUBLIC_RETENTION_URL"].flatMap((name) => {
  const value = process.env[name] ?? ""
  const problem = value.startsWith("__NEXT_PUBLIC_") ? null : urlSettingError(value)
  return problem ? [`${name} ${problem}`] : []
})
if (settingProblems.length > 0) throw new Error(`Invalid optional settings: ${settingProblems.join("; ")}`)

// The interface language of this build (src/lib/language.ts): the English one lives under /en.
const LOCALE = process.env.NEXT_PUBLIC_LOCALE || "uk"
if (LOCALE !== "uk" && LOCALE !== "en") throw new Error(`NEXT_PUBLIC_LOCALE must be uk or en, got: ${LOCALE}`)

// Dev-only: DEV_ALLOWED_ORIGINS (comma list of hosts) when set, otherwise the configured hosts and event sites.
const devOrigins = process.env.DEV_ALLOWED_ORIGINS
  ? process.env.DEV_ALLOWED_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean)
  : [
      ...PLATFORM_HOSTS,
      `*.${DOMAIN}`,
    ]

// Dev-only Content-Security-Policy (`next dev` serves real headers; the export gets its CSP from
// deploy/csp.sh at container start, so `headers` is not defined for production builds).
// Same directives as production, except script-src: dev needs inline scripts and eval (React dev
// stack, HMR) and cannot use hashes, and connect-src also allows the HMR websocket.
// Hosts and vendor toggles come from the same env as production.
function devContentSecurityPolicy(): string {
  const api = `https://api.${DOMAIN}`
  const script = ["'self'", "'unsafe-inline'", "'unsafe-eval'"]
  const connect = ["'self'", api, "ws:", "wss:"]
  // The retention file of the installation (optional): its origin only, when it is set.
  const retention = process.env.NEXT_PUBLIC_RETENTION_URL?.trim()
  if (retention?.startsWith("https://")) connect.push(new URL(retention).origin)
  if (process.env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID?.trim()) {
    script.push("https://www.googletagmanager.com")
    connect.push("https://*.google-analytics.com", "https://*.analytics.google.com", "https://*.googletagmanager.com", "https://www.google.com/ccm/", "https://*.doubleclick.net")
  }
  return [
    "default-src 'self'",
    `script-src ${script.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src ${connect.join(" ")}`,
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ")
}

const nextConfig: NextConfig = {
  ...(process.env.NODE_ENV === "development"
    ? { headers: async () => [{ source: "/:path*", headers: [{ key: "Content-Security-Policy", value: devContentSecurityPolicy() }] }] }
    : {}),
  // The static export has one `errors` page that serves /errors/<groupID> (nginx does the same in
  // production, see deploy/nginx.conf); `next dev` has no nginx, so it rewrites here.
  ...(process.env.NODE_ENV === "development"
    ? { rewrites: async () => [{ source: "/errors/:groupID", destination: "/errors" }] }
    : {}),
  output: process.env.NODE_ENV === "production" ? "export" : undefined,
  images: {
    unoptimized: true,
  },
  // trailingSlash: every page exports as /<path>/index.html and the canonical URL ends with a slash. Without it a nested
  // route (profile, profile/sessions) exported both profile.html and a profile/ directory, which nginx answered with 403.
  // nginx redirects a slashless page path once to the slashed one (deploy/nginx/server.conf).
  trailingSlash: true,
  basePath: LOCALE === "en" ? "/en" : "",
  // Each export bundles its own catalog and fetches the other only for a switch (src/i18n/own.ts): a constant condition
  // does not drop an imported JSON module, so the English build resolves the module itself.
  ...(LOCALE === "en" ? { turbopack: { resolveAlias: { "@/i18n/own": "./src/i18n/own.en.ts" } } } : {}),
  // Build version for the "Report details" mail of a frontend crash.
  env: { NEXT_PUBLIC_APP_VERSION: process.env.APP_VERSION || process.env.npm_package_version || "dev" },
  allowedDevOrigins: [...new Set(devOrigins)],
  devIndicators: false,
  // Dev in a container: file events of a mounted folder get lost there, so the files are polled (DEV_POLL_MS).
  // DEV_ASSET_ID goes into the address of every file, so a cache on the way never serves files of an earlier start.
  ...(process.env.DEV_ASSET_ID ? { deploymentId: process.env.DEV_ASSET_ID } : {}),
  ...(process.env.DEV_POLL_MS ? { watchOptions: { pollIntervalMs: Number(process.env.DEV_POLL_MS) } } : {}),
}

export default nextConfig
