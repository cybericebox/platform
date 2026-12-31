// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {PrivateEventBootstrap} from "./PrivateEventBootstrap";

vi.mock("next/navigation", () => ({usePathname: () => "/"}));
const clientEvent = vi.hoisted(() => {
    class ClientEventInfoError extends Error {constructor(readonly status: number, readonly requestId?: string) {super(String(status));}}
    return {ClientEventInfoError, getClientEventInfo: vi.fn(() => new Promise(() => {}))};
});
vi.mock("@/api/clientEventInfo", () => clientEvent);
vi.mock("@/api/manage", () => ({getManageAccess: vi.fn(() => new Promise(() => {})), ManageApiError: class extends Error {}}));
const currentUser = vi.hoisted(() => ({getCurrentUser: vi.fn(async () => null as unknown)}));
vi.mock("@/api/clientAuth", () => currentUser);
vi.mock("./GuestShell", () => ({GuestShell: ({children}: {children: React.ReactNode}) => <div>{children}</div>}));

const UNAVAILABLE = "Захід не знайдено або у вас немає доступу";
const replace = vi.fn();
afterEach(() => {cleanup(); replace.mockReset(); currentUser.getCurrentUser.mockResolvedValue(null);});
beforeEach(() => {Object.defineProperty(window, "location", {configurable: true, value: {href: "https://ev.example.test/challenges", pathname: "/challenges", replace}});});
describe("PrivateEventBootstrap", () => {
    it("renders verified server preview immediately without a browser permission roundtrip", () => {
        const client = new QueryClient();
        const event = {EventID: "event-1", Name: "SSR preview", LogoURL: "", Theme: {Brand: "#123456", AccentLight: "#123456", AccentDark: "#123456", AccentLive: "#123456"}} as Parameters<typeof PrivateEventBootstrap>[0]["initialEvent"];
        render(<QueryClientProvider client={client}><PrivateEventBootstrap initialEvent={event}><p>Server document</p></PrivateEventBootstrap></QueryClientProvider>);
        expect(screen.getByText("Server document")).toBeTruthy();
    });
    it("reuses manager identity and access for immediate preview navigation", () => {
        const client = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: 60_000}}});
        client.setQueryData(["event-manager-public-info"], {
            EventID: "event-1", Name: "Подія", LogoURL: "", Theme: {Brand: "#211A52", AccentLight: "#211A52", AccentDark: "#E6E6EE", AccentLive: "#FFFFFF"},
        });
        client.setQueryData(["event-management-access", "event-1"], {CanManage: true});
        render(<QueryClientProvider client={client}><PrivateEventBootstrap><p>Готова сторінка</p></PrivateEventBootstrap></QueryClientProvider>);
        expect(screen.getByText("Готова сторінка")).toBeTruthy();
        expect(screen.queryByRole("status", {name: "Завантажуємо попередній перегляд заходу…"})).toBeNull();
    });

    it("shows the one unavailable screen for a visitor when the server and the browser both get 404, with no redirect and no brand", async () => {
        clientEvent.getClientEventInfo.mockRejectedValueOnce(new clientEvent.ClientEventInfoError(404));
        const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
        render(<QueryClientProvider client={client}><PrivateEventBootstrap><p>Сторінка</p></PrivateEventBootstrap></QueryClientProvider>);
        expect(await screen.findByRole("heading", {name: UNAVAILABLE})).toBeTruthy();
        expect(screen.queryByText("Сторінка")).toBeNull();
        expect(replace).not.toHaveBeenCalled();
        expect(document.querySelector("img[src^='http']")).toBeNull();
    });
});

// An event nobody registers in by themselves tells a stranger nothing, the server included; the people of it are let in by
// the backend, which answers the browser.
describe("PrivateEventBootstrap of an event the backend let the person into", () => {
    const answer = (Status: number, Registration = 0) => ({EventID: "event-1", Name: "Подія", LogoURL: "", Status, Registration, Theme: {Brand: "#211A52", AccentLight: "#211A52", AccentDark: "#E6E6EE", AccentLive: "#FFFFFF"}});
    async function renderWith(status: number, registration = 0) {
        const {getManageAccess} = await import("@/api/manage");
        vi.mocked(getManageAccess).mockClear();
        clientEvent.getClientEventInfo.mockResolvedValueOnce(answer(status, registration));
        const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
        render(<QueryClientProvider client={client}><PrivateEventBootstrap open={event => <p>Звичайний сайт {event.EventID}</p>}><p>Сторінка</p></PrivateEventBootstrap></QueryClientProvider>);
        return vi.mocked(getManageAccess);
    }

    it.each([1, 2, 3])("draws the ordinary site of an open event (status %i) and asks for no right of the staff", async status => {
        const asked = await renderWith(status);
        expect(await screen.findByText("Звичайний сайт event-1")).toBeTruthy();
        expect(asked).not.toHaveBeenCalled();
        expect(document.title).toBe("Подія");
    });

    it.each([0, 4])("keeps an event that is not open to participants (status %i) for its staff, whatever the registration", async status => {
        for (const registration of [0, 2]) {
            const asked = await renderWith(status, registration);
            await vi.waitFor(() => expect(asked).toHaveBeenCalledWith("event-1"));
            expect(screen.queryByText("Звичайний сайт event-1")).toBeNull();
            cleanup();
        }
    });

    it("refuses a participant of a closed event with the one unavailable screen", async () => {
        const {getManageAccess} = await import("@/api/manage");
        clientEvent.getClientEventInfo.mockResolvedValueOnce(answer(4));
        vi.mocked(getManageAccess).mockRejectedValueOnce(Object.assign(new Error("403"), {status: 403}));
        const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
        render(<QueryClientProvider client={client}><PrivateEventBootstrap open={() => <p>Звичайний сайт</p>}><p>Сторінка</p></PrivateEventBootstrap></QueryClientProvider>);
        expect(await screen.findByRole("heading", {name: UNAVAILABLE})).toBeTruthy();
        expect(screen.queryByText("Звичайний сайт")).toBeNull();
    });
});

describe("PrivateEventBootstrap without a session", () => {
    it("shows the same unavailable screen on 401 (private event, no access) with only the sign-in button and no redirect", async () => {
        clientEvent.getClientEventInfo.mockRejectedValueOnce(new clientEvent.ClientEventInfoError(401));
        const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
        render(<QueryClientProvider client={client}><PrivateEventBootstrap><p>Сторінка</p></PrivateEventBootstrap></QueryClientProvider>);
        expect(await screen.findByRole("heading", {name: UNAVAILABLE})).toBeTruthy();
        expect(await screen.findByRole("link", {name: "Увійти"})).toBeTruthy();
        expect(replace).not.toHaveBeenCalled();
    });

    it("shows the same unavailable screen to a signed-in account without access (403), without the sign-in button", async () => {
        currentUser.getCurrentUser.mockResolvedValue({ID: "u1", Email: "a@b.test"});
        clientEvent.getClientEventInfo.mockRejectedValueOnce(new clientEvent.ClientEventInfoError(403));
        const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
        render(<QueryClientProvider client={client}><PrivateEventBootstrap><p>Сторінка</p></PrivateEventBootstrap></QueryClientProvider>);
        expect(await screen.findByRole("heading", {name: UNAVAILABLE})).toBeTruthy();
        await vi.waitFor(() => expect(currentUser.getCurrentUser).toHaveBeenCalled());
        expect(screen.queryByRole("link", {name: "Увійти"})).toBeNull();
        expect(screen.queryByText(/a@b\.test/)).toBeNull();
        expect(replace).not.toHaveBeenCalled();
    });
});

describe("PrivateEventBootstrap when the browser read fails", () => {
    function renderBootstrap() {
        const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
        render(<QueryClientProvider client={client}><PrivateEventBootstrap><p>Сторінка</p></PrivateEventBootstrap></QueryClientProvider>);
    }

    it("a network failure is the backend being unavailable, never the not-found screen", async () => {
        clientEvent.getClientEventInfo.mockRejectedValueOnce(new TypeError("Failed to fetch"));
        renderBootstrap();
        expect(await screen.findByRole("banner")).toBeTruthy();
        expect(screen.queryByRole("heading", {name: UNAVAILABLE})).toBeNull();
        expect(screen.queryByRole("button", {name: "Спробувати ще раз"})).toBeNull();
    });

    it("a proxy 503 without X-Request-ID is the backend being unavailable", async () => {
        clientEvent.getClientEventInfo.mockRejectedValueOnce(new clientEvent.ClientEventInfoError(503));
        renderBootstrap();
        expect(await screen.findByRole("banner")).toBeTruthy();
        expect(screen.queryByRole("heading", {name: UNAVAILABLE})).toBeNull();
    });

    it("a 5xx with X-Request-ID is the 500 page with the 8-character reference and no code prefix", async () => {
        clientEvent.getClientEventInfo.mockRejectedValueOnce(new clientEvent.ClientEventInfoError(500, "a1b2c3d4-0000-4000-8000-000000000000"));
        renderBootstrap();
        expect(await screen.findByRole("button", {name: "Спробувати ще раз"})).toBeTruthy();
        expect(screen.getByText(/Номер звернення: a1b2c3d4$/)).toBeTruthy();
        expect(screen.queryByRole("heading", {name: UNAVAILABLE})).toBeNull();
    });

    it("shows the error screen with a retry, never a blank page, on a server error", async () => {
        clientEvent.getClientEventInfo.mockRejectedValueOnce(new clientEvent.ClientEventInfoError(500));
        renderBootstrap();
        expect(await screen.findByRole("button", {name: "Спробувати ще раз"})).toBeTruthy();
    });
});
