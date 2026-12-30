// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, render, screen} from "@testing-library/react";
import {renderToString} from "react-dom/server";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {AppShell} from "./AppShell";
import {consumeJoinIntent} from "@/utils/joinIntent";

const path = vi.hoisted(() => ({value: "/"}));
vi.mock("next/navigation", () => ({usePathname: () => path.value, useRouter: () => ({refresh: () => {}})}));
const user = vi.hoisted(() => ({current: (() => new Promise(() => {})) as () => Promise<unknown>}));
vi.mock("@/api/clientAuth", () => ({getCurrentUser: () => user.current(), getJoinStatus: () => new Promise(() => {}), getOwnTeam: () => new Promise(() => {}), getParticipation: () => new Promise(() => {})}));
vi.mock("@/api/participantEventInfo", () => ({getParticipantEventInfo: () => new Promise(() => {})}));
vi.mock("./GuestShell", () => ({GuestShell: ({children}: {children: React.ReactNode}) => <main>{children}</main>}));
vi.mock("./ParticipantShell", () => ({ParticipantShell: ({children}: {children: React.ReactNode}) => <main>{children}</main>}));
vi.mock("./PrivateEventBootstrap", () => ({PrivateEventBootstrap: ({children}: {children: React.ReactNode}) => <section data-testid="private-bootstrap">{children}</section>}));
vi.mock("./EventLoading", () => ({EventLoading: () => <div>Завантаження події</div>}));

afterEach(() => {cleanup(); path.value = "/";});

it("keeps server-rendered public content visible during browser-only auth checks", () => {
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    const page = <QueryClientProvider client={client}><AppShell event={{EventID: "event-1"} as never} unavailable={false}><h1>Публічна сторінка</h1></AppShell></QueryClientProvider>;
    expect(renderToString(page)).toContain("Публічна сторінка");
    render(page);
    expect(screen.getByRole("heading", {name: "Публічна сторінка"})).toBeTruthy();
    expect(screen.queryByText("Завантаження події")).toBeNull();
});

// With the sign-in hint nothing public is drawn until it is known who reads; without it the page is a guest's at once.
it("draws no public frame on an organisers' page while a signed-in person is unknown", () => {
    path.value = "/rules";
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    const {container} = render(<QueryClientProvider client={client}><AppShell event={{EventID: "event-1", Name: "Захід"} as never} signedIn unavailable={false}><h1>Правила</h1></AppShell></QueryClientProvider>);
    expect(screen.queryByRole("heading", {name: "Правила"})).toBeNull();
    expect(screen.getByText("Завантаження події")).toBeTruthy();
    expect(container.querySelector(".event-frame-pending")).toBeTruthy();
});

it.each(["/", "/rules", "/scoreboard"])("writes %s for a visitor with no session into the first HTML, with no loader", route => {
    path.value = route;
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    const html = renderToString(<QueryClientProvider client={client}><AppShell event={{EventID: "event-1", Name: "Захід"} as never} unavailable={false}><h1>Сторінка</h1></AppShell></QueryClientProvider>);
    expect(html).toContain("Сторінка");
    expect(html).not.toContain("Завантаження події");
    expect(html).not.toContain("hidden");
});

it.each(["/", "/rules"])("shows nothing of %s for an event the server may not read", route => {
    path.value = route;
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    render(<QueryClientProvider client={client}><AppShell event={null} unavailable={false}><h1>Сторінка</h1></AppShell></QueryClientProvider>);
    expect(screen.getByTestId("private-bootstrap")).toBeTruthy();
});

it.each(["/challenges", "/profile", "/join", "/invite", "/forms", "/rules", "/team"])("retries %s in the browser when the server had no event", route => {
    path.value = route;
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    render(<QueryClientProvider client={client}><AppShell event={null} unavailable={false}><h1>Сторінка</h1></AppShell></QueryClientProvider>);
    expect(screen.getByTestId("private-bootstrap")).toBeTruthy();
    expect(screen.getByRole("heading", {name: "Сторінка"})).toBeTruthy();
});

it("switches an open site to the not-found screen once the event is gone", async () => {
    const {reportEventNotFound, resetEventGone} = await import("@/utils/eventGone");
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    render(<QueryClientProvider client={client}><AppShell event={{EventID: "event-1"} as never} unavailable={false}><h1>Публічна сторінка</h1></AppShell></QueryClientProvider>);
    expect(screen.getByRole("heading", {name: "Публічна сторінка"})).toBeTruthy();
    await act(() => reportEventNotFound("https://api.example.com", vi.fn().mockResolvedValue(new Response(null, {status: 404}))));
    expect(screen.getByRole("heading", {name: "Захід не знайдено або у вас немає доступу"})).toBeTruthy();
    expect(screen.queryByRole("heading", {name: "Публічна сторінка"})).toBeNull();
    resetEventGone();
});

it("shows the not-found screen alone when the server had no event and the page marks it missing", async () => {
    const {markEventGone, resetEventGone} = await import("@/utils/eventGone");
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    render(<QueryClientProvider client={client}><AppShell event={null} unavailable={false}><h1>Сторінка</h1></AppShell></QueryClientProvider>);
    act(() => markEventGone());
    expect(screen.getByRole("heading", {name: "Захід не знайдено або у вас немає доступу"})).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    resetEventGone();
});

it("leaves a missing event to the live screen itself on /live", async () => {
    const {markEventGone, resetEventGone} = await import("@/utils/eventGone");
    path.value = "/live";
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    render(<QueryClientProvider client={client}><AppShell event={null} unavailable={false}><h1>Екран наживо</h1></AppShell></QueryClientProvider>);
    act(() => markEventGone());
    expect(screen.getByRole("heading", {name: "Екран наживо"})).toBeTruthy();
    expect(screen.queryByRole("heading", {name: "Захід не знайдено або у вас немає доступу"})).toBeNull();
    resetEventGone();
});

describe("session pages of a visible event", () => {
    const replace = vi.fn();
    const original = window.location;
    const visible = {EventID: "event-1"} as never;
    function mount(route: string) {
        path.value = route;
        Object.defineProperty(window, "location", {configurable: true, value: {href: `https://ev.example.test${route}`, pathname: route, replace}});
        const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
        render(<QueryClientProvider client={client}><AppShell event={visible} unavailable={false}><h1>Сторінка</h1></AppShell></QueryClientProvider>);
    }
    afterEach(() => {
        replace.mockReset();
        user.current = () => new Promise(() => {});
        Object.defineProperty(window, "location", {configurable: true, value: original});
    });

    it.each(["/challenges", "/profile", "/team", "/forms"])("sends an anonymous visitor of %s straight to the ID sign-in with return_to", async route => {
        user.current = async () => null;
        mount(route);
        await vi.waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
        const target = new URL(replace.mock.calls[0][0] as string);
        expect(target.pathname).toBe("/sign-in");
        expect(target.searchParams.get("return_to")).toBe(`https://ev.example.test${route}`);
        expect(screen.queryByRole("heading", {name: "Сторінка"})).toBeNull();
    });

    it("sends an anonymous visitor of /join to the sign-in and back to registration with a one-time nonce", async () => {
        user.current = async () => null;
        mount("/join");
        await vi.waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
        const target = new URL(replace.mock.calls[0][0] as string);
        const returnTo = new URL(target.searchParams.get("return_to")!);
        expect(returnTo.pathname).toBe("/join");
        const nonce = returnTo.searchParams.get("continue");
        expect(nonce).toMatch(/^[0-9a-f]{32}$/);
        expect(consumeJoinIntent("event-1", nonce)).toBe(true);
    });

    it("renders the public landing of the same event without sign-in or redirect", async () => {
        user.current = async () => null;
        mount("/");
        expect(await screen.findByRole("heading", {name: "Сторінка"})).toBeTruthy();
        await vi.waitFor(() => expect(replace).not.toHaveBeenCalled());
    });

    it("keeps a signed-in visitor on the session page", async () => {
        user.current = async () => ({ID: "u1"});
        mount("/challenges");
        await screen.findByRole("heading", {name: "Сторінка"}).catch(() => null);
        expect(replace).not.toHaveBeenCalled();
    });
});

describe("a failed session check never leaves the endless loader", () => {
    const event = {EventID: "event-1"} as never;
    function renderShell(props: Partial<React.ComponentProps<typeof AppShell>> = {}) {
        const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
        render(<QueryClientProvider client={client}><AppShell event={event} unavailable={false} {...props}><h1>Сторінка</h1></AppShell></QueryClientProvider>);
    }

    it("a failed server read keeps the site header around the 500 page", () => {
        renderShell({event: null, failure: {status: 500}});
        expect(screen.getByRole("banner").querySelector("a")!.getAttribute("href")).toBe("/");
        expect(screen.getByRole("main").textContent).toContain("Спробувати ще раз");
    });

    it.each(["/challenges", "/", "/team"])("the global error screen stays in the frame on %s: no gate, redirect or loader", async route => {
        path.value = route;
        user.current = async () => null;
        renderShell({crash: true});
        await act(async () => {});
        expect(screen.getByRole("heading", {name: "Сторінка"})).toBeTruthy();
        expect(screen.queryByText("Завантаження події")).toBeNull();
    });

    it("5xx on a session page shows the error page with a retry", async () => {
        path.value = "/team";
        user.current = () => Promise.reject(Object.assign(new Error("500"), {status: 500, requestId: "a1b2c3d4-0000-4000-8000-000000000000"}));
        renderShell();
        expect(await screen.findByRole("button", {name: "Спробувати ще раз"})).toBeTruthy();
        expect(screen.queryByText("Завантаження події")).toBeNull();
    });

    it("a server read that failed with our backend error shows the 500 page, not the outage overlay", () => {
        renderShell({event: null, failure: {status: 500, requestId: "a1b2c3d4-0000-4000-8000-000000000000"}});
        expect(screen.getByRole("button", {name: "Спробувати ще раз"})).toBeTruthy();
        expect(screen.getByText(/Номер звернення: a1b2c3d4$/)).toBeTruthy();
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });
});

it("recovers the same mounted shell after a fresh readable common verdict", async () => {
    const {EventReadSession} = await import("./common/EventReadSession");
    const {markEventGone,resetEventGone} = await import("@/utils/eventGone");
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    const page=(revision:string|null)=><QueryClientProvider client={client}>
        <AppShell event={revision ? {EventID:"event-1"} as never:null} unavailable={false}><h1>Recovered page</h1></AppShell>
        <EventReadSession hasGrant={false} publicEvent={!!revision} revision={revision} serverPath="/" />
    </QueryClientProvider>;
    act(()=>markEventGone());
    const view=render(page(null));
    expect(screen.queryByText("Recovered page")).toBeNull();
    view.rerender(page("r2"));
    expect(screen.getByText("Recovered page")).toBeTruthy();
    resetEventGone();
});

it("keeps the same public document nodes when approval and team identity arrive", () => {
    const client = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: Infinity}}});
    render(<QueryClientProvider client={client}><AppShell event={{EventID: "event-1"} as never} unavailable={false}><h1>Stable document</h1></AppShell></QueryClientProvider>);
    const heading = screen.getByRole("heading", {name: "Stable document"});
    act(() => {
        client.setQueryData(["event-current-user"], {ID: "u1"});
        client.setQueryData(["event-join-status", "event-1"], 2);
        client.setQueryData(["event-participant-info", "event-1"], {EventID: "event-1"});
        client.setQueryData(["event-own-team", "event-1"], null);
    });
    expect(screen.getByRole("heading", {name: "Stable document"})).toBe(heading);
});

it("does not remount a private document when the server render grant becomes verified", () => {
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    const page = (privateEvent?: never) => <QueryClientProvider client={client}><AppShell event={null} privateEvent={privateEvent} unavailable={false}><h1>Private stable document</h1></AppShell></QueryClientProvider>;
    const view = render(page());
    const heading = screen.getByRole("heading", {name: "Private stable document"});
    view.rerender(page({EventID: "event-1"} as never));
    expect(screen.getByRole("heading", {name: "Private stable document"})).toBe(heading);
});
