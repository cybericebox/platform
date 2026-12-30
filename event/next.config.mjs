import {readFileSync} from "node:fs"
import {flagSettingError, urlSettingError} from "./src/utils/settingRules.ts"

// One base domain: NEXT_PUBLIC_DOMAIN is the only host input and every host derives from it (src/**/hosts.ts, deploy/base-domain.sh; the daemon and
// the infrastructure renderer share the rule and tests/base-domain-vectors.json). The Docker build bakes a placeholder for it.
const DOMAIN = process.env.NEXT_PUBLIC_DOMAIN ?? ""
if (!DOMAIN) throw new Error("NEXT_PUBLIC_DOMAIN is required")
if (DOMAIN !== "__NEXT_PUBLIC_DOMAIN__" && (DOMAIN.length > 253 || !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/.test(DOMAIN))) {
    throw new Error(`NEXT_PUBLIC_DOMAIN must be a bare lowercase host name (no scheme, port or path), got: ${DOMAIN}`)
}
const PLATFORM_HOSTS = [DOMAIN, `api.${DOMAIN}`, `id.${DOMAIN}`, `admin.${DOMAIN}`, `exercises.${DOMAIN}`]

// Every other operator value is required from the env (no fallbacks): a missing one fails the build.
const REQUIRED = ["NEXT_PUBLIC_SUPPORT_EMAIL"];
const missing = REQUIRED.filter((name) => !process.env[name]?.trim());
if (missing.length) throw new Error(`Missing required env: ${missing.join(", ")}`);

// Optional installation settings (src/utils/settings.ts): empty or unset = not shown; a set value must follow the one rule (deploy/cfg-check.sh,
// tests/cfg-vectors.json). The image build bakes placeholders, which are not checked here: the entrypoint checks the real values.
const settingProblems = [
    ...["NEXT_PUBLIC_MAIN_SITE_URL", "NEXT_PUBLIC_COOKIES_URL", "NEXT_PUBLIC_TERMS_URL", "NEXT_PUBLIC_PRIVACY_URL"].map((name) => [name, urlSettingError]),
    ["NEXT_PUBLIC_SHOW_ICE_DEPARTMENT_SUPPORT", flagSettingError],
].flatMap(([name, rule]) => {
    const value = process.env[name] ?? "";
    const problem = value.startsWith("__NEXT_PUBLIC_") ? null : rule(value);
    return problem ? [`${name} ${problem}`] : [];
});
if (settingProblems.length > 0) throw new Error(`Invalid optional settings: ${settingProblems.join("; ")}`);

// Dev-only: served through the nginx edge on the real domain (event tags are
// arbitrary subdomains), so Next's dev resources are cross-origin and blocked
// by default. DEV_ALLOWED_ORIGINS (comma list) overrides; otherwise the configured
// hosts and event subdomains are allowed.
const devOrigins = process.env.DEV_ALLOWED_ORIGINS?.trim()
    ? process.env.DEV_ALLOWED_ORIGINS.split(",").map((d) => d.trim()).filter(Boolean)
    : [`*.${DOMAIN}`, ...PLATFORM_HOSTS];
/** @type {import('next').NextConfig} */
const nextConfig = () => {
    return {
        images: {
            unoptimized: true,
            remotePatterns: [
                {
                    protocol: 'https',
                    hostname: '**',
                    port: '',
                },
            ],
            minimumCacheTTL: 24 * 60 * 60,// 24 hours
        },
        env: {NEXT_PUBLIC_APP_VERSION: JSON.parse(readFileSync("package.json", "utf8")).version},
        // A page opened a moment ago comes back at once instead of behind the loader while the server is asked again.
        // Page segments hold no personal data (the browser reads it), and sign-out, a change of account and a revision of
        // a page all call router.refresh(), which empties this cache.
        experimental: {staleTimes: {dynamic: 30}},
        output: 'standalone',
        // images.unoptimized is set, so the image optimizer never loads sharp: keep its native libvips
        // (~45 MB, an optional dependency of next) out of the standalone trace.
        // the dependencies are installed at the platform root (npm workspaces)
        outputFileTracingExcludes: {'*': ['node_modules/sharp/**', 'node_modules/@img/**', '../node_modules/sharp/**', '../node_modules/@img/**']},
        allowedDevOrigins: [...new Set(devOrigins)],
    };
};

export default nextConfig;
