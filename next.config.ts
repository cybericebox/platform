import { readFileSync } from "node:fs"
import type { NextConfig } from "next"
import { devFrameSrc, labDomainList } from "./src/lib/consoleFrame.ts"
import { urlSettingError } from "./src/lib/settingRules.ts"

// Static export for the exercise catalog.
// One base domain: NEXT_PUBLIC_DOMAIN is the only host input and every host derives from it (src/**/hosts.ts, deploy/base-domain.sh; the daemon and
// the infrastructure renderer share the rule and tests/base-domain-vectors.json). The Docker build bakes a placeholder for it.
const DOMAIN = process.env.NEXT_PUBLIC_DOMAIN ?? ""
if (!DOMAIN) throw new Error("NEXT_PUBLIC_DOMAIN is required")
if (DOMAIN !== "__NEXT_PUBLIC_DOMAIN__" && (DOMAIN.length > 253 || !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/.test(DOMAIN))) {
  throw new Error(`NEXT_PUBLIC_DOMAIN must be a bare lowercase host name (no scheme, port or path), got: ${DOMAIN}`)
}
// The editor fixture mode (canned API, no backend) is for `next dev` only: a production build must not carry it.
if (process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_EDITOR_FIXTURES) {
  throw new Error("NEXT_PUBLIC_EDITOR_FIXTURES is a dev-only switch and must not be set for a production build")
}
// Build version for error reports (package.json).
const APP_VERSION = (JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string }).version
const PLATFORM_HOSTS = [DOMAIN, `api.${DOMAIN}`, `id.${DOMAIN}`, `admin.${DOMAIN}`, `exercises.${DOMAIN}`]

// Every other operator value is required: a missing one fails the build.
const REQUIRED = [
  "NEXT_PUBLIC_SUPPORT_EMAIL",
]
const missing = REQUIRED.filter((name) => !process.env[name]?.trim())
if (missing.length) throw new Error(`Missing required env: ${missing.join(", ")}`)

// Optional installation settings (src/lib/settings.ts): empty or unset = not shown; a set value must follow the one rule (deploy/cfg-check.sh,
// tests/cfg-vectors.json). The image build bakes placeholders, which are not checked here: the entrypoint checks the real values.
const settingProblems = ["NEXT_PUBLIC_MAIN_SITE_URL", "NEXT_PUBLIC_COOKIES_URL"].flatMap((name) => {
  const value = process.env[name] ?? ""
  const problem = value.startsWith("__NEXT_PUBLIC_") ? null : urlSettingError(value)
  return problem ? [`${name} ${problem}`] : []
})
if (settingProblems.length > 0) throw new Error(`Invalid optional settings: ${settingProblems.join("; ")}`)

// The interface language of this build (src/lib/language.ts): the English one lives under /en.
const LOCALE = process.env.NEXT_PUBLIC_LOCALE || "uk"
if (LOCALE !== "uk" && LOCALE !== "en") throw new Error(`NEXT_PUBLIC_LOCALE must be uk or en, got: ${LOCALE}`)

// Dev-only: `next dev` accepts the configured hosts (and event sites) behind a local proxy/tunnel.
const devHosts = [
  ...PLATFORM_HOSTS,
  `*.${DOMAIN}`,
  ...(process.env.DEV_ALLOWED_ORIGINS ?? "").split(",").map((h) => h.trim()).filter(Boolean),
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
  if (process.env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID?.trim()) {
    script.push("https://www.googletagmanager.com")
    connect.push("https://*.google-analytics.com", "https://*.analytics.google.com", "https://*.googletagmanager.com", "https://www.google.com/ccm/", "https://*.doubleclick.net")
  }
  // The lab hosts: labs.<domain> plus the optional NEXT_PUBLIC_LAB_DOMAINS (same rule as deploy/csp.sh). The grant form of the test lab
  // posts to them (form-action) and the console of a device is framed from them (frame-src).
  const extraLabDomains = labDomainList(process.env.NEXT_PUBLIC_LAB_DOMAINS)
  const formAction = ["'self'", ...[...new Set([`labs.${DOMAIN}`, ...extraLabDomains])].map((d) => `https://*.${d}`)]
  return [
    "default-src 'self'",
    `script-src ${script.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src ${connect.join(" ")}`,
    // The films of a theory task are shown from the API.
    `media-src 'self' ${api}`,
    // The lab domains (https://*.labs.<domain> and the extra ones; isConsoleFrameUrl narrows each to one label); the dev fixture mode also frames its canned console page ('self' and blob:).
    `frame-src ${devFrameSrc(DOMAIN, Boolean(process.env.NEXT_PUBLIC_EDITOR_FIXTURES), extraLabDomains)}`,
    "object-src 'none'",
    "base-uri 'self'",
    `form-action ${formAction.join(" ")}`,
    "frame-ancestors 'none'",
  ].join("; ")
}

const nextConfig: NextConfig = {
  ...(process.env.NODE_ENV === "development"
    ? { headers: async () => [{ source: "/:path*", headers: [{ key: "Content-Security-Policy", value: devContentSecurityPolicy() }] }] }
    : {}),
  output: process.env.NODE_ENV === "production" ? "export" : undefined,
  env: { NEXT_PUBLIC_APP_VERSION: APP_VERSION },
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
  devIndicators: false,
  allowedDevOrigins: [...new Set(devHosts)],
}

export default nextConfig
