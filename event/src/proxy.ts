import {NextResponse, type NextRequest} from "next/server";
import {buildCsp, generateNonce} from "@/utils/csp";
import {eventHostMissing} from "@/utils/server/eventHostMissing";
import {READ_COOKIE, hasStaffGrant} from "@/utils/server/staffGrant";

// Per-request nonce CSP. The nonce goes to the render through the request headers
// (Next reads it from the CSP header and stamps its own scripts) and to the browser
// through the response header. The layout reads x-nonce for its inline scripts.
// A rewrite counts as internal only when its origin is the one this server listens on (the same rule Next uses for its own
// request URL: HOSTNAME and PORT, https when the edge says so). request.nextUrl carries the public host, which Next would
// then try to reach as an external site.
function ownURL(request: NextRequest): URL {
    const protocol = request.headers.get("x-forwarded-proto")?.includes("https") ? "https" : "http";
    const hostname = process.env.HOSTNAME || "localhost";
    const url = new URL(`${request.nextUrl.pathname}${request.nextUrl.search}`, `${protocol}://${hostname.includes(":") && !hostname.startsWith("[") ? `[${hostname}]` : hostname}:${process.env.PORT || 3000}`);
    return url;
}

// Set by the API on the parent domain while a session exists (with the functional consent); always "1".
const SIGNED_IN_HINT_COOKIE = "cib_signed_in";

export const liveCacheControl = "private, no-store, max-age=0";

export async function proxy(request: NextRequest) {
    // A form the browser sent itself (the page was not ready): the same page again, without what was typed.
    if (request.method === "POST" && !request.headers.has("next-action")) {
        return new NextResponse(null, {status: 303, headers: {Location: `${request.nextUrl.pathname}${request.nextUrl.search}`}});
    }
    const nonce = generateNonce();
    const csp = buildCsp(nonce, {
        NEXT_PUBLIC_DOMAIN: process.env.NEXT_PUBLIC_DOMAIN,
        NEXT_PUBLIC_GOOGLE_ANALYTICS_ID: process.env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID,
        NEXT_PUBLIC_LAB_DOMAINS: process.env.NEXT_PUBLIC_LAB_DOMAINS,
        NODE_ENV: process.env.NODE_ENV,
    });
    const headers = new Headers(request.headers);
    headers.set("x-nonce", nonce);
    headers.set("x-event-pathname", request.nextUrl.pathname);
    headers.set("Content-Security-Policy", csp);
    // An unknown or hidden event answers 404 with the page it always had: the status is the only change.
    // The check is anonymous, so a hidden event stays 200 for its staff: a valid preview grant for this host. The
    // grant comes only after the first page has loaded, so two readers are never told 404 either: the management pages
    // (their status says nothing about the event) and a browser with the signed-in hint (it grants nothing, and the
    // status stops depending on whether the event exists).
    const host = request.headers.get("host");
    // The live screen tells a missing event itself (a screen link may open an unpublished one): no 404 status here.
    const live = request.nextUrl.pathname === "/live";
    const unchecked = live || request.nextUrl.pathname === "/manage" || request.nextUrl.pathname.startsWith("/manage/")
        || request.cookies.has(SIGNED_IN_HINT_COOKIE);
    const missing = !unchecked && (await eventHostMissing(host)) && !(await hasStaffGrant(host, request.cookies.get(READ_COOKIE)?.value));
    const response = missing ? NextResponse.rewrite(ownURL(request), {request: {headers}, status: 404}) : NextResponse.next({request: {headers}});
    response.headers.set("Content-Security-Policy", csp);
    if (live) {
        // A screen link page (?token=…) is for its screen only: nothing on the way stores it, and it sends no referrer.
        response.headers.set("Cache-Control", liveCacheControl);
        response.headers.set("Referrer-Policy", "no-referrer");
    }
    return response;
}

export const config = {
    matcher: [{
        source: "/((?!api|_next/static|_next/image|favicon.ico|platform-favicon.ico|assets).*)",
    }],
};
