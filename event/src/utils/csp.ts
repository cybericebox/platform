// Content-Security-Policy builder. Pure: the proxy passes the nonce and the env in.
// Every origin derives from NEXT_PUBLIC_DOMAIN; the only literals are Google Analytics'
// own endpoints, added only when NEXT_PUBLIC_GOOGLE_ANALYTICS_ID is set.

import {deriveHosts} from "@/utils/hosts";

export type CspEnv = {
    NEXT_PUBLIC_DOMAIN?: string;
    NEXT_PUBLIC_GOOGLE_ANALYTICS_ID?: string;
    // Comma list of extra lab base domains (agents with another lab domain), optional.
    NEXT_PUBLIC_LAB_DOMAINS?: string;
    NODE_ENV?: string;
};

const GA_SCRIPT = ["https://www.googletagmanager.com"];
const GA_CONNECT = [
    "https://www.googletagmanager.com",
    "https://*.google-analytics.com",
    "https://*.analytics.google.com",
    "https://*.googletagmanager.com",
];

// goober (react-hot-toast) reads window.__nonce__, get-nonce (Radix dialogs) reads __webpack_nonce__.
export function nonceScript(nonce: string | undefined): string {
    return nonce ? `window.__nonce__=window.__webpack_nonce__=${JSON.stringify(nonce)}` : "";
}

export function generateNonce(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return btoa(String.fromCharCode(...bytes));
}

function hostOrigin(host: string | undefined): string | null {
    const value = host?.trim();
    return value ? `https://${value}` : null;
}

const DOMAIN_NAME = /^(?=.{1,253}$)[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)+$/;

// Lab devices live at <device>-<code>.<lab base domain>. The grant form is posted to them (form-action also covers
// the redirect that follows), so every lab base domain is allowed as a wildcard host: our own labs.<domain>
// (the pattern of the deployment) plus the optional NEXT_PUBLIC_LAB_DOMAINS. An entry that is not a plain domain
// name is dropped, so the env cannot add a scheme, port, path or another directive to the policy.
export function labFormTargets(domain: string | undefined, extra: string | undefined): string[] {
    const bases = [domain?.trim() ? `labs.${domain.trim()}` : "", ...(extra ?? "").split(",")]
        .map(value => value.trim().toLowerCase()).filter(value => DOMAIN_NAME.test(value));
    return [...new Set(bases)].map(base => `https://*.${base}`);
}

export function buildCsp(nonce: string, env: CspEnv): string {
    const dev = env.NODE_ENV === "development";
    const domain = env.NEXT_PUBLIC_DOMAIN?.trim();
    const api = hostOrigin(domain ? deriveHosts(domain).api : undefined);
    const ga = Boolean(env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID?.trim());

    const scriptSrc = ["'self'", `'nonce-${nonce}'`, ...(ga ? GA_SCRIPT : []), ...(dev ? ["'unsafe-eval'"] : [])];
    // Next's dev server injects <style> tags without a nonce; production uses nonce + files only.
    const styleSrc = dev ? ["'self'", "'unsafe-inline'"] : ["'self'", `'nonce-${nonce}'`];
    const connectSrc = ["'self'", ...(api ? [api] : []), ...(ga ? GA_CONNECT : []), ...(dev ? ["ws:", "wss:"] : [])];

    const directives: Record<string, string[]> = {
        "default-src": ["'self'"],
        "script-src": scriptSrc,
        "style-src": styleSrc,
        // React renders style="" attributes (theme variables, text alignment): attributes only, never <style>.
        "style-src-attr": ["'unsafe-inline'"],
        // Organizer images (logos, banners, markdown) come from any https host; blob/data for QR codes and previews.
        "img-src": ["'self'", "data:", "blob:", "https:"],
        "font-src": ["'self'", "data:"],
        "connect-src": connectSrc,
        "media-src": ["'self'", "blob:", "https:"],
        "object-src": ["'none'"],
        "base-uri": ["'self'"],
        "form-action": ["'self'", ...labFormTargets(domain, env.NEXT_PUBLIC_LAB_DOMAINS)],
        "frame-ancestors": ["'none'"],
        // The two video providers a theory task may embed, loaded only when the person asks for the video.
        "frame-src": ["https://www.youtube-nocookie.com", "https://player.vimeo.com"],
        "worker-src": ["'self'", "blob:"],
        "manifest-src": ["'self'"],
    };
    const parts = Object.entries(directives).map(([name, values]) => `${name} ${values.join(" ")}`);
    if (!dev) parts.push("upgrade-insecure-requests");
    return parts.join("; ");
}
