// @vitest-environment jsdom
import {act, cleanup, render} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {LiveContentBlocks} from "./LiveContentBlocks";

const router = vi.hoisted(() => ({refresh: vi.fn()}));
vi.mock("next/navigation", () => ({useRouter: () => router}));

const first = Date.parse("2026-10-16T10:00:00.000Z");
const moment = new Date(first + 30_000).toISOString();
const section = (id: string, label: string) => ({id, type: "section" as const, label});
const stub = {id: "secret", type: "pending" as const, showAt: moment};
const answer = (serverNow: number, blocks: unknown[], next: string | null) => Response.json({Data: {
    Page: {Slug: "_landing", Title: "", Document: {blocks}}, Variables: {}, ServerNow: new Date(serverNow).toISOString(), NextChangeAt: next,
}});
const page = (serverNow = first) => <QueryClientProvider client={new QueryClient()}>
    <LiveContentBlocks eventID="event" revision="r1" initialNow={serverNow} nextChangeAt={moment}
        document={{blocks: [section("open", "Open"), stub]}} initialVariables={{}} />
</QueryClientProvider>;
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(first);
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    router.refresh.mockClear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("asks ahead, keeps the place empty while the answer is held, then shows the block without a reload", async () => {
    let release: (response: Response) => void = () => undefined;
    const fetcher = vi.fn(() => new Promise<Response>(resolve => { release = resolve; }));
    vi.stubGlobal("fetch", fetcher);
    const view = render(page());
    const open = view.getByRole("heading", {name: "Open"});

    await wait(20_000);
    expect(fetcher).not.toHaveBeenCalled();
    await wait(5_600);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, options] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain(`/api/events/event/content/pages/_landing?at=${encodeURIComponent(moment)}`);
    expect(options.credentials).toBe("include");
    expect(view.queryByRole("heading", {name: "Secret"})).toBeNull();

    await wait(4_400);
    await act(async () => { release(answer(first + 30_020, [section("open", "Open"), section("secret", "Secret")], null)); });
    await wait(1);
    expect(view.getByRole("heading", {name: "Secret"})).toBeTruthy();
    expect(view.getByRole("heading", {name: "Open"})).toBe(open);
    expect(view.getByRole("status").textContent).not.toBe("");
    expect(router.refresh).not.toHaveBeenCalled();
    await wait(60_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
});

it("counts by the server clock, not the browser clock", async () => {
    const fetcher = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal("fetch", fetcher);
    // The browser is an hour behind the server.
    vi.setSystemTime(first - 3_600_000);
    render(page());
    await wait(26_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
});

it("asks again when the answer came before the moment", async () => {
    const fetcher = vi.fn()
        .mockImplementationOnce(async () => answer(first + 10_000, [section("open", "Open"), stub], moment))
        .mockImplementation(async () => answer(first + 30_020, [section("open", "Open"), section("secret", "Secret")], null));
    vi.stubGlobal("fetch", fetcher);
    const view = render(page());
    await wait(26_000);
    expect(view.queryByRole("heading", {name: "Secret"})).toBeNull();
    await wait(25_000);
    expect(view.getByRole("heading", {name: "Secret"})).toBeTruthy();
});

it("takes a moved moment from an answer that came before the old one", async () => {
    const moved = new Date(first + 120_000).toISOString();
    const fetcher = vi.fn()
        .mockImplementationOnce(async () => answer(first + 26_000, [section("open", "Open"), stub], moved))
        .mockImplementation(async () => answer(first + 120_020, [section("open", "Open"), section("secret", "Secret")], null));
    vi.stubGlobal("fetch", fetcher);
    const view = render(page());
    await wait(60_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await wait(60_000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect((fetcher.mock.calls[1] as unknown as [string])[0]).toContain(encodeURIComponent(moved));
    expect(view.getByRole("heading", {name: "Secret"})).toBeTruthy();
});

it("tries again after a failure and reads the whole page anew when the block reads keep failing", async () => {
    const fetcher = vi.fn().mockRejectedValue(new TypeError("offline"));
    vi.stubGlobal("fetch", fetcher);
    render(page());
    await wait(120_000);
    expect(fetcher).toHaveBeenCalledTimes(5);
    expect(router.refresh).toHaveBeenCalledTimes(1);
});

it("asks at once when a sleeping tab comes back after the moment", async () => {
    const fetcher = vi.fn(async () => answer(first + 90_000, [section("secret", "Secret")], null));
    vi.stubGlobal("fetch", fetcher);
    const view = render(page());
    // The clock moves on while no timer runs.
    vi.setSystemTime(first + 90_000);
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    await wait(1);
    expect(view.getByRole("heading", {name: "Secret"})).toBeTruthy();
});
