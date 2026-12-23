// Whether a link stays on this event's own site, as a path the router can open without loading the document again.
// The caller has already checked that the address is safe to link at all; this only picks how it opens. Anything the
// router does not serve (another origin, the API, a file, an anchor on this very page) is left to the browser.
export function internalPath(href: string, current: string = window.location.href): string | null {
    let url: URL;
    let here: URL;
    try {
        here = new URL(current);
        url = new URL(href, here);
    } catch {
        return null;
    }
    if (url.origin !== here.origin || url.username || url.password) return null;
    const path = url.pathname;
    if (path.startsWith("//") || /^\/(api|_next)(\/|$)/.test(path) || /\.[a-z0-9]+$/i.test(path)) return null;
    if (url.hash && path === here.pathname && url.search === here.search) return null;
    return `${path}${url.search}${url.hash}`;
}
