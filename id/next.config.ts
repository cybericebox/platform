import type { NextConfig } from "next"
import { flagSettingError, urlSettingError } from "./src/lib/settingRules.ts"

// Static export for id-frontend (identity / auth portal).
// - output: 'export' (production builds only) produces the `out/` directory for static hosting (nginx);
//   `next dev` runs as a normal Next app.
// - images.unoptimized: true is required when using static export (no server-side image optimization).

// One base domain: NEXT_PUBLIC_DOMAIN is the only host input and every host derives from it (src/**/hosts.ts, deploy/base-domain.sh; the daemon and
// the infrastructure renderer share the rule and tests/base-domain-vectors.json). The Docker build bakes a placeholder for it.
const DOMAIN = process.env.NEXT_PUBLIC_DOMAIN ?? ""
if (!DOMAIN) throw new Error("NEXT_PUBLIC_DOMAIN is required")
if (DOMAIN !== "__NEXT_PUBLIC_DOMAIN__" && (DOMAIN.length > 253 || !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/.test(DOMAIN))) {
  throw new Error(`NEXT_PUBLIC_DOMAIN must be a bare lowercase host name (no scheme, port or path), got: ${DOMAIN}`)
}
const PLATFORM_HOSTS = [DOMAIN, `api.${DOMAIN}`, `id.${DOMAIN}`, `admin.${DOMAIN}`, `exercises.${DOMAIN}`]

// Every operator value comes from env; a missing one fails the build (no fallbacks).
const REQUIRED = [
  "NEXT_PUBLIC_SUPPORT_EMAIL",
]
const missing = REQUIRED.filter((name) => !process.env[name]?.trim())
if (missing.length > 0) {
  throw new Error(`Missing required environment variables: ${missing.join(", ")}`)
}

// Optional installation settings (src/lib/settings.ts): empty or unset = not shown; a set value must follow the one rule (deploy/cfg-check.sh,
// tests/cfg-vectors.json). The image build bakes placeholders, which are not checked here: the entrypoint checks the real values.
const settingProblems = [
  ...["NEXT_PUBLIC_MAIN_SITE_URL", "NEXT_PUBLIC_TERMS_URL", "NEXT_PUBLIC_PRIVACY_URL", "NEXT_PUBLIC_COOKIES_URL"].map((name) => [name, urlSettingError] as const),
  ["NEXT_PUBLIC_SHOW_ICE_DEPARTMENT_SUPPORT", flagSettingError] as const,
].flatMap(([name, rule]) => {
  const value = process.env[name] ?? ""
  const problem = value.startsWith("__NEXT_PUBLIC_") ? null : rule(value)
  return problem ? [`${name} ${problem}`] : []
})
if (settingProblems.length > 0) throw new Error(`Invalid optional settings: ${settingProblems.join("; ")}`)

// The interface language of this build (src/lib/language.ts): the English one lives under /en.
const LOCALE = process.env.NEXT_PUBLIC_LOCALE || "uk"
if (LOCALE !== "uk" && LOCALE !== "en") throw new Error(`NEXT_PUBLIC_LOCALE must be uk or en, got: ${LOCALE}`)

// Dev-only: the app is served through a proxy on the real hosts (not localhost), so Next's dev
// resources (fonts, HMR) are cross-origin and blocked by default. DEV_ALLOWED_ORIGINS (comma
// list) overrides; otherwise the configured hosts and every event site are allowed.
const devOrigins = process.env.DEV_ALLOWED_ORIGINS?.trim()
  ? process.env.DEV_ALLOWED_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean)
  : [...new Set([...PLATFORM_HOSTS, `*.${DOMAIN}`])]

// Dev-only Content-Security-Policy (`next dev` serves real headers; the export gets its CSP from
// deploy/csp.sh at container start, so `headers` is not defined for production builds).
// Same directives as production, except script-src: dev needs inline scripts and eval (React dev
// stack, HMR) and cannot use hashes, and connect-src also allows the HMR websocket.
// Hosts and vendor toggles come from the same env as production.
function devContentSecurityPolicy(): string {
  const api = `https://api.${DOMAIN}`
  const script = ["'self'", "'unsafe-inline'", "'unsafe-eval'"]
  const connect = ["'self'", api, "ws:", "wss:"]
  let frame = "'none'"
  if (process.env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID?.trim()) {
    script.push("https://www.googletagmanager.com")
    connect.push("https://*.google-analytics.com", "https://*.analytics.google.com", "https://*.googletagmanager.com", "https://www.google.com/ccm/", "https://*.doubleclick.net")
  }
  const captcha = process.env.NEXT_PUBLIC_CAPTCHA_PROVIDER?.trim()
  if (captcha === "recaptcha") {
    script.push("https://www.google.com/recaptcha/", "https://www.gstatic.com/recaptcha/")
    connect.push("https://www.google.com/recaptcha/")
    frame = "https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/"
  } else if (captcha === "turnstile") {
    script.push("https://challenges.cloudflare.com")
    connect.push("https://challenges.cloudflare.com")
    frame = "https://challenges.cloudflare.com"
  }
  return [
    "default-src 'self'",
    `script-src ${script.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src ${connect.join(" ")}`,
    `frame-src ${frame}`,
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
  allowedDevOrigins: devOrigins,
}

export default nextConfig
