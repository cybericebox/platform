import {NextRequest} from "next/server";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

const read = vi.hoisted(() => vi.fn());
const grants = vi.hoisted(() => ({has: vi.fn<(host: string | null, token?: string) => Promise<boolean>>(async () => false)}));
vi.mock("@/api/publicFetch", () => ({fetchPublic: read}));
vi.mock("@/utils/server/staffGrant", () => ({READ_COOKIE: "__Host-cib-event-read", hasStaffGrant: grants.has}));

import {proxy} from "./proxy";

let counter = 0;
const request = (host: string, path = "/") => new NextRequest(`https://${host}${path}`, {headers: {host}});
const host = () => `h${++counter}.example.test`;

beforeEach(() => {read.mockReset(); grants.has.mockReset(); grants.has.mockResolvedValue(false);});
afterEach(() => {vi.clearAllMocks();});

describe("event site status", () => {
    it("answers 404 for an unknown host on every route", async () => {
        const h = host();
        read.mockResolvedValue({status: 404, body: null});
        for (const path of ["/", "/faq", "/p/rules", "/scoreboard"]) expect((await proxy(request(h, path))).status).toBe(404);
    });
    it("never answers 404 on the management pages or to a signed-in browser: the staff grant comes only after the first load", async () => {
        read.mockResolvedValue({status: 404, body: null});
        const h = host();
        for (const path of ["/manage", "/manage/exercises"]) expect((await proxy(request(h, path))).status).toBe(200);
        const signedIn = new NextRequest(`https://${h}/`, {headers: {host: h, cookie: "cib_signed_in=1"}});
        expect((await proxy(signedIn)).status).toBe(200);
        expect((await proxy(request(h, "/managers"))).status).toBe(404);
    });
    it("answers 404 for a hidden event read anonymously (the API gives the same 404)", async () => {
        read.mockResolvedValue({status: 404, body: null});
        expect((await proxy(request(host()))).status).toBe(404);
    });
    it("answers 200 for a public event landing", async () => {
        read.mockResolvedValue({status: 200, body: {}});
        expect((await proxy(request(host()))).status).toBe(200);
    });
    it("keeps 200 when the API is unreachable or fails", async () => {
        read.mockRejectedValueOnce(new Error("down"));
        expect((await proxy(request(host()))).status).toBe(200);
        read.mockResolvedValueOnce({status: 503, body: null});
        expect((await proxy(request(host()))).status).toBe(200);
    });
    it("remembers an unknown host for the negative window without asking the API again", async () => {
        const h = host();
        read.mockResolvedValue({status: 404, body: null});
        await proxy(request(h));
        await proxy(request(h, "/faq"));
        expect(read).toHaveBeenCalledTimes(1);
    });
    it("asks the API at most once for a known public host within the window", async () => {
        const h = host();
        read.mockResolvedValue({status: 200, body: {}});
        for (let i = 0; i < 25; i++) expect((await proxy(request(h, i % 2 ? "/" : "/faq"))).status).toBe(200);
        expect(read).toHaveBeenCalledTimes(1);
    });
    it("does not turn a sign-in-gated answer (401/403) into a 404", async () => {
        for (const status of [401, 403]) {
            read.mockResolvedValueOnce({status, body: null});
            expect((await proxy(request(host(), "/team"))).status).toBe(200);
        }
    });
    it("rewrites to the origin the server itself listens on, never to the public host", async () => {
        vi.stubEnv("HOSTNAME", "127.0.0.1");
        vi.stubEnv("PORT", "3001");
        read.mockResolvedValue({status: 404, body: null});
        const response = await proxy(new NextRequest("https://a.example.test/faq?x=1", {headers: {host: host(), "x-forwarded-proto": "https"}}));
        expect(response.headers.get("x-middleware-rewrite")).toBe("https://127.0.0.1:3001/faq?x=1");
        vi.unstubAllEnvs();
    });
    it("still sets the CSP and nonce on a 404", async () => {
        read.mockResolvedValue({status: 404, body: null});
        const response = await proxy(request(host()));
        expect(response.headers.get("Content-Security-Policy")).toContain("nonce-");
    });
    // A form post from here to a lab host must carry the site as its Origin; with no-referrer the browser sends
    // "Origin: null" and the lab proxy refuses every grant. Only the screen-link page (/live) sends no referrer.
    it("sets no Referrer-Policy on the pages that open a lab, only on /live", async () => {
        read.mockResolvedValue({status: 200, body: {}});
        for (const path of ["/", "/challenges", "/manage/labs", "/scoreboard"]) expect((await proxy(request(host(), path))).headers.get("Referrer-Policy")).toBeNull();
        expect((await proxy(request(host(), "/live"))).headers.get("Referrer-Policy")).toBe("no-referrer");
    });
    it("lets forms post to the lab hosts of the configured domains, so the grant form is not blocked", async () => {
        vi.stubEnv("NEXT_PUBLIC_DOMAIN", "example.test");
        vi.stubEnv("NEXT_PUBLIC_LAB_DOMAINS", "labs.other.test");
        read.mockResolvedValue({status: 200, body: {}});
        const csp = (await proxy(request(host()))).headers.get("Content-Security-Policy") ?? "";
        expect(csp.split("; ").find(part => part.startsWith("form-action "))).toBe("form-action 'self' https://*.labs.example.test https://*.labs.other.test");
        vi.unstubAllEnvs();
    });
});

describe("staff preview grant on a hidden event", () => {
    const tokenFor = (aud: string, preview = true) => `grant-${aud}-${preview}`;
    it("keeps 200 for a valid grant of this host and 404 without one", async () => {
        const h = host();
        read.mockResolvedValue({status: 404, body: null});
        grants.has.mockImplementation(async (hostName: string | null, token?: string) => token === tokenFor(`https://${hostName}`));
        const withGrant = new NextRequest(`https://${h}/team`, {headers: {host: h, cookie: `__Host-cib-event-read=${tokenFor(`https://${h}`)}`}});
        expect((await proxy(withGrant)).status).toBe(200);
        expect((await proxy(request(h, "/team"))).status).toBe(404);
        const foreign = new NextRequest(`https://${h}/team`, {headers: {host: h, cookie: `__Host-cib-event-read=${tokenFor("https://other.example.test")}`}});
        expect((await proxy(foreign)).status).toBe(404);
    });
});

describe("the live screen page", () => {
    it("is never stored and sends no referrer", async () => {
        read.mockResolvedValue({status: 200, body: {}});
        const response = await proxy(request(host(), "/live?token=abc"));
        expect(response.headers.get("Cache-Control")).toBe("private, no-store, max-age=0");
        expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
        const other = await proxy(request(host(), "/scoreboard"));
        expect(other.headers.get("Referrer-Policy")).toBeNull();
    });

    it("leaves a missing or unpublished event to the screen: no 404 status from the shell", async () => {
        read.mockResolvedValue({status: 404, body: null});
        expect((await proxy(request(host(), "/live?token=abc"))).status).toBe(200);
    });
});
