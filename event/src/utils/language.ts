// The interface language of the platform: the cib_lang cookie on the parent domain, written by the language switchers
// only and followed by every site. No cookie is Ukrainian; the browser language is never guessed. The server renders a
// page in the language of the request, and a switch changes the texts in place (i18n/switchLanguage).
import {hosts} from "@/utils/hosts";
import {COOKIE_LANGUAGE} from "@/utils/storageKeys";

export type Lang = "uk" | "en";

export const parseLang = (value: string | undefined): Lang => value === "en" ? "en" : "uk";

let current: Lang = "uk";
const listeners = new Set<() => void>();
// The server renders many requests at once, so it cannot keep the language in a variable: while a page is rendered, the
// provider answers from the request's own React context (i18n/LanguageProvider).
let serverLang: (() => Lang | undefined) | undefined;

export function setServerLang(resolve: () => Lang | undefined): void {
    serverLang = resolve;
}

/** The language shown now. */
export function getLang(): Lang {
    return (typeof window === "undefined" ? serverLang?.() : undefined) ?? current;
}

/** BCP-47 locale of the language shown: for Intl, sorting and date formatting, so they match the texts. */
export function getLocale(): "uk-UA" | "en-GB" {
    return getLang() === "en" ? "en-GB" : "uk-UA";
}

export function subscribeLang(listener: () => void): () => void {
    listeners.add(listener);
    return () => {listeners.delete(listener);};
}

/** Only the provider (the first render) and i18n/switchLanguage call this. */
export function setLang(lang: Lang): void {
    if (lang === current) return;
    current = lang;
    listeners.forEach(listener => listener());
}

const MAX_AGE = 60 * 60 * 24 * 365;

/** Keep the choice for a year, for every site of the platform. */
export function rememberLanguage(lang: Lang): void {
    // a choice once kept for this host alone would win over the shared one
    document.cookie = `${COOKIE_LANGUAGE}=; Path=/; Max-Age=0`;
    document.cookie = `${COOKIE_LANGUAGE}=${lang}; Path=/; Domain=.${hosts().cookieDomain}; SameSite=Lax; Secure; Max-Age=${MAX_AGE}`;
}
