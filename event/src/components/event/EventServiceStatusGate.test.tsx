// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen} from "@testing-library/react";
import {renderToStaticMarkup} from "react-dom/server";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import uk from "../../../messages/uk.json";
import {getServiceStatus, reportServiceAvailable, reportServiceUnavailable, trackApiFetch} from "@/utils/serviceStatus";
import {APP_ROOT_ID, EventServiceStatusGate} from "./EventServiceStatusGate";
import {AppShell} from "./AppShell";

const navigation = vi.hoisted(() => ({pathname: "/", refresh: () => {}}));
vi.mock("next/navigation", () => ({usePathname: () => navigation.pathname, useRouter: () => ({refresh: navigation.refresh})}));
vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<object>(), apiOrigin: "https://api.test"}));

afterEach(() => {
    cleanup();
    act(() => { reportServiceAvailable(); });
    vi.useRealTimers();
    vi.unstubAllGlobals();
    navigation.pathname = "/";
});

function withQuery(node: React.ReactNode, client = new QueryClient()) {
    return <QueryClientProvider client={client}>{node}</QueryClientProvider>;
}

describe("trackApiFetch", () => {
    it("reports network failures and 5xx on API calls only", async () => {
        const failing = trackApiFetch(() => Promise.reject(new TypeError("Failed to fetch")), "https://api.test");
        await expect(failing("https://elsewhere.test/x")).rejects.toThrow();
        expect(getServiceStatus()).toBe("up");
        await expect(failing("https://api.test/api/x")).rejects.toThrow();
        expect(getServiceStatus()).toBe("suspect");
        reportServiceAvailable();

        await trackApiFetch(() => Promise.resolve(new Response("", {status: 404})), "https://api.test")("https://api.test/api/x");
        expect(getServiceStatus()).toBe("up");
        await trackApiFetch(() => Promise.resolve(new Response("", {status: 503})), "https://api.test")("https://api.test/api/x");
        expect(getServiceStatus()).toBe("suspect");
    });

    it("never counts a stream request, whatever happens to it", async () => {
        const failing = trackApiFetch(() => Promise.reject(new TypeError("network error")), "https://api.test");
        await expect(failing("https://api.test/api/events/e1/results/live?lastEventId=3")).rejects.toThrow();
        await expect(failing("https://api.test/api/events/e1/manage/solution-attempts/live")).rejects.toThrow();
        await expect(failing("https://api.test/api/x", {headers: {Accept: "text/event-stream"}})).rejects.toThrow();
        await trackApiFetch(() => Promise.resolve(new Response("", {status: 503})), "https://api.test")("https://api.test/api/events/e1/results/live");
        expect(getServiceStatus()).toBe("up");
    });

    it("does not count 4xx answers", async () => {
        for (const status of [400, 401, 403, 404, 409, 429]) {
            await trackApiFetch(() => Promise.resolve(new Response("", {status})), "https://api.test")("https://api.test/api/events/self/info");
        }
        expect(getServiceStatus()).toBe("up");
    });

    it("does not count a timed-out request", async () => {
        const timedOut = trackApiFetch(() => Promise.reject(new DOMException("timeout", "TimeoutError")), "https://api.test");
        await expect(timedOut("https://api.test/api/x")).rejects.toThrow();
        expect(getServiceStatus()).toBe("up");
    });

    it("does not treat an aborted request as an outage", async () => {
        const controller = new AbortController();
        controller.abort();
        const aborted = trackApiFetch(() => Promise.reject(new DOMException("aborted", "AbortError")), "https://api.test");
        await expect(aborted("https://api.test/api/x", {signal: controller.signal})).rejects.toThrow();
        expect(getServiceStatus()).toBe("up");
    });
});

describe("a read of the API", () => {
    const json = {headers: {Accept: "application/json"}};
    const hanging = () => trackApiFetch((_, init) => new Promise((resolve, reject) => {
        setTimeout(() => resolve(new Response("{}")), 25_000);
        init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
    }), "https://api.test");

    it("that is only slow is waited for", async () => {
        vi.useFakeTimers();
        const answer = hanging()("https://api.test/api/x", json);
        await vi.advanceTimersByTimeAsync(25_000);
        expect((await answer).status).toBe(200);
        expect(getServiceStatus()).toBe("up");
    });

    it("with no answer in half a minute fails; a report has no limit", async () => {
        vi.useFakeTimers();
        const never = trackApiFetch((_, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason))), "https://api.test");
        const answer = expect(never("https://api.test/api/x", json)).rejects.toMatchObject({name: "TimeoutError"});
        let settled = false;
        void never("https://api.test/api/events/e1/manage/analytics/overview", json).finally(() => { settled = true; });
        await vi.advanceTimersByTimeAsync(30_000);
        await answer;
        expect(settled).toBe(false);
        expect(getServiceStatus()).toBe("suspect");
    });

    it("that the server keeps refusing as busy is answered within eight seconds, repeats included", async () => {
        vi.useFakeTimers();
        const busy = vi.fn(async () => new Response("", {status: 503, headers: {"Retry-After": "5"}}));
        const answer = trackApiFetch(busy, "https://api.test")("https://api.test/api/x", json);
        await vi.advanceTimersByTimeAsync(8_000);
        expect((await answer).status).toBe(503);
        expect(busy).toHaveBeenCalledTimes(2);
    });
});

describe("EventServiceStatusGate", () => {
    it("shows over the page after a failed confirmation and hides on recovery", async () => {
        vi.useFakeTimers();
        const fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
        vi.stubGlobal("fetch", fetch);
        const client = new QueryClient();
        const invalidate = vi.spyOn(client, "invalidateQueries");
        render(withQuery(<><div id={APP_ROOT_ID}><h1>Сторінка</h1></div><EventServiceStatusGate /></>, client));

        act(() => { reportServiceUnavailable(); });
        expect(screen.queryByRole("alertdialog")).toBeNull();
        await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
        expect(fetch).toHaveBeenCalledOnce();
        expect(screen.queryByRole("alertdialog")).toBeNull();
        await act(async () => { await vi.advanceTimersByTimeAsync(14_999); });
        expect(screen.queryByRole("alertdialog")).toBeNull();
        await act(async () => { await vi.advanceTimersByTimeAsync(1); });
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(screen.getByRole("alertdialog")).toBeTruthy();
        expect(screen.getByText(uk["shell.unavailable.title"])).toBeTruthy();
        // The page underneath stays rendered, dimmed and inert, and comes back with the page on recovery.
        expect(screen.getByText("Сторінка")).toBeTruthy();
        const root = document.getElementById(APP_ROOT_ID)!;
        expect(root.className).toContain("ib-service-down-behind");
        expect(root.hasAttribute("inert")).toBe(true);
        expect(screen.getByRole("status").textContent).toBe(uk["shell.unavailable.nextTry"].replace("{seconds}", "3"));
        expect(screen.getByRole("button", {name: uk["shell.unavailable.retryNow"]})).toBeTruthy();

        fetch.mockResolvedValue(new Response("{}", {status: 200}));
        await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(root.hasAttribute("inert")).toBe(false);
        expect(root.className).not.toContain("ib-service-down-behind");
        expect(getServiceStatus()).toBe("up");
        expect(invalidate).toHaveBeenCalled();
    });

    it("with a site header: covers only the content, so the header and side menu stay usable", async () => {
        vi.useFakeTimers();
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
        const page = (title: string) => <><div id={APP_ROOT_ID}><aside>menu</aside><header className="ib-navbar">bar</header><main key={title}>{title}</main><footer>foot</footer></div><EventServiceStatusGate serverUnavailable /></>;
        const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
            return {top: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}), bottom: this.tagName === "HEADER" ? 56 : 0, left: this.tagName === "MAIN" ? 240 : 0} as DOMRect;
        });
        const client = new QueryClient();
        const view = render(withQuery(page("first"), client));
        const dialog = screen.getByRole("alertdialog");
        expect(dialog.getAttribute("aria-modal")).toBeNull();
        expect(dialog.parentElement!.getAttribute("style")).toBe("top: 56px; left: 240px; z-index: 39;");
        // Tab reaches the header from the card
        expect(fireEvent.keyDown(dialog, {key: "Tab"})).toBe(true);
        expect(document.getElementById(APP_ROOT_ID)!.hasAttribute("inert")).toBe(false);
        for (const text of ["first", "foot"]) expect(screen.getByText(text).hasAttribute("inert")).toBe(true);
        for (const text of ["menu", "bar"]) expect(screen.getByText(text).hasAttribute("inert")).toBe(false);
        // another screen replaced the content: the new one is covered too
        await act(async () => { view.rerender(withQuery(page("second"), client)); });
        expect(screen.getByText("second").hasAttribute("inert")).toBe(true);
        rect.mockRestore();
    });

    it("shows nothing when the API is back before the first probe (10 s)", async () => {
        vi.useFakeTimers();
        const fetch = vi.fn().mockResolvedValue(new Response("{}", {status: 200}));
        vi.stubGlobal("fetch", fetch);
        render(withQuery(<EventServiceStatusGate />));
        act(() => { reportServiceUnavailable(); });
        await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
        expect(fetch).toHaveBeenCalledOnce();
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(getServiceStatus()).toBe("up");
    });

    it("shows nothing when the first probe fails but the API is back for the second (20 s)", async () => {
        vi.useFakeTimers();
        const fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
        vi.stubGlobal("fetch", fetch);
        render(withQuery(<EventServiceStatusGate />));
        act(() => { reportServiceUnavailable(); });
        await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
        expect(getServiceStatus()).toBe("suspect");
        fetch.mockResolvedValue(new Response("{}", {status: 200}));
        await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(getServiceStatus()).toBe("up");
    });

    it("stays hidden when the probe gets a 4xx: the API answers", async () => {
        vi.useFakeTimers();
        const fetch = vi.fn().mockResolvedValue(new Response("{}", {status: 403}));
        vi.stubGlobal("fetch", fetch);
        render(withQuery(<EventServiceStatusGate />));
        act(() => { reportServiceUnavailable(); });
        await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
        expect(fetch).toHaveBeenCalledWith("https://api.test/api/auth/me", expect.objectContaining({credentials: "include"}));
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(getServiceStatus()).toBe("up");
    });

    it("shows the modal after a stream failure only when a normal call fails too", async () => {
        vi.useFakeTimers();
        const fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
        vi.stubGlobal("fetch", fetch);
        render(withQuery(<EventServiceStatusGate />));
        const tracked = trackApiFetch(fetch, "https://api.test");
        await act(async () => { await expect(tracked("https://api.test/api/events/e1/results/live")).rejects.toThrow(); });
        await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
        expect(screen.queryByRole("alertdialog")).toBeNull();

        await act(async () => { await expect(tracked("https://api.test/api/events/self/info")).rejects.toThrow(); });
        await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
        expect(screen.getByRole("alertdialog")).toBeTruthy();
        expect(screen.getByText(uk["shell.unavailable.nextTry"].replace("{seconds}", "3"))).toBeTruthy();
    });

    it("retries at once on 'Try now' and keeps the modal while the API is down", async () => {
        const fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
        vi.stubGlobal("fetch", fetch);
        render(withQuery(<EventServiceStatusGate serverUnavailable />));
        await act(async () => { fireEvent.click(screen.getByRole("button", {name: uk["shell.unavailable.retryNow"]})); });
        expect(fetch).toHaveBeenCalledOnce();
        expect(screen.getByRole("alertdialog")).toBeTruthy();
    });

    it("refreshes the server render once the API answers after a server-side outage", async () => {
        const refresh = vi.fn();
        navigation.refresh = refresh;
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", {status: 200})));
        render(withQuery(<EventServiceStatusGate serverUnavailable />));
        await act(async () => { fireEvent.click(screen.getByRole("button", {name: uk["shell.unavailable.retryNow"]})); });
        expect(refresh).toHaveBeenCalledOnce();
    });

    it("renders the /manage frame with the modal when the server-side event fetch failed", () => {
        navigation.pathname = "/manage/participants";
        const html = renderToStaticMarkup(withQuery(<AppShell event={null} unavailable><p>page</p></AppShell>));
        expect(html).toContain("ib-admin-shell");
        expect(html).toContain('role="alertdialog"');
        expect(html).toContain(uk["shell.unavailable.title"]);
        expect(html).not.toContain(">page<");
    });
});

describe("trackApiFetch request id", () => {
    it("a 5xx with X-Request-ID is our backend answering, not an outage; one without is", async () => {
        await trackApiFetch(() => Promise.resolve(new Response("", {status: 500, headers: {"X-Request-ID": "a1b2c3d4"}})), "https://api.test")("https://api.test/api/x");
        expect(getServiceStatus()).toBe("up");
        await trackApiFetch(() => Promise.resolve(new Response("", {status: 502})), "https://api.test")("https://api.test/api/x");
        expect(getServiceStatus()).toBe("suspect");
    });
});
