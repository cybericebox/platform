// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

vi.mock("./EventBrandLogo", () => ({EventBrandLogo: () => <img alt="" data-testid="event-logo" />, useEventBrandName: () => "Кубок CTF", useEventBrandUnknown: () => false}));
vi.mock("@/utils/origins", () => ({idOrigin: "https://id.example.test", mainOrigin: "https://example.test", apiOrigin: "", eventOrigin: () => "", adminOrigin: "", exercisesOrigin: ""}));
const getCurrentUser = vi.fn();
vi.mock("@/api/clientAuth", () => ({getCurrentUser: () => getCurrentUser(), profilePictureUrl: () => "", getCatalogAccess: async () => false}));
// the bell and the account menu of the bar have their own tests
vi.mock("@ui/user-menus/InboxButton", () => ({InboxButton: () => null}));
vi.mock("@ui/user-menus/AccountMenu", () => ({AccountMenu: () => null}));

const getEventOpening = vi.fn<() => Promise<unknown>>(async () => null);
vi.mock("@/api/eventOpening", () => ({getEventOpening: () => getEventOpening()}));

import {EventUnavailableScreen} from "./EventUnavailableScreen";
import {readCachedLogo, writeCachedBrand} from "@/utils/eventBrandCache";

function renderScreen() {
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    render(<QueryClientProvider client={client}><EventUnavailableScreen /></QueryClientProvider>);
}

afterEach(() => {cleanup(); getCurrentUser.mockReset(); getEventOpening.mockReset(); getEventOpening.mockResolvedValue(null);});

describe("EventUnavailableScreen", () => {
    it("is the 404 error page: two-line title, no event branding even inside an event, the platform crest in the footer", async () => {
        getCurrentUser.mockResolvedValue(null);
        const {container} = render(<QueryClientProvider client={new QueryClient()}><EventUnavailableScreen /></QueryClientProvider>);
        expect(screen.getByRole("heading", {name: "Захід не знайдено або у вас немає доступу"})).toBeTruthy();
        expect(container.querySelectorAll(".ib-error__line")).toHaveLength(2);
        expect(container.querySelector('[data-state-picture="notfound"]')).not.toBeNull();
        expect(container.querySelector("main#main .ib-error")).toBeTruthy();
        // the platform's own bar stands over it
        expect(container.querySelector("header .ib-navbar__name")?.textContent).toBe("Cyber\u00A0ICE\u00A0Box");
        expect(screen.queryByTestId("event-logo")).toBeNull();
        expect(screen.queryByText("Кубок CTF")).toBeNull();
        expect(container.querySelector(".ib-error__brand")?.textContent).toBe("Cyber\u00A0ICE\u00A0Box");
        expect(document.title).toBe("Захід не знайдено або у вас немає доступу");
    });

    it("offers a single secondary 'Sign in' without a session", async () => {
        getCurrentUser.mockResolvedValue(null);
        const {container} = render(<QueryClientProvider client={new QueryClient()}><EventUnavailableScreen /></QueryClientProvider>);
        const signIn = await screen.findByRole("link", {name: "Увійти"});
        expect(signIn.className).toBe("ib-btn");
        expect(container.querySelector(".ib-error__actions")?.children).toHaveLength(1);
        expect(container.querySelector(".ib-btn--primary")).toBeNull();
    });

    it("offers no sign-in to an account that is already signed in", async () => {
        getCurrentUser.mockResolvedValue({ID: "u1", Email: "a@b.test"});
        const {container} = render(<QueryClientProvider client={new QueryClient()}><EventUnavailableScreen /></QueryClientProvider>);
        await vi.waitFor(() => expect(getCurrentUser).toHaveBeenCalled());
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(screen.queryByRole("link", {name: "Увійти"})).toBeNull();
        expect(container.querySelector(".ib-error__actions")).toBeNull();
    });

    const later = () => new Date(Date.now() + 2 * 86_400_000).toISOString();

    it("tells a person of the event when its site opens, with no way to the card without the right", async () => {
        getCurrentUser.mockResolvedValue({ID: "u1", Email: "a@b.test"});
        getEventOpening.mockResolvedValue({EventID: "e1", AvailableFrom: later(), CreatedAt: new Date().toISOString(), CanChangeDate: false});
        const {container} = render(<QueryClientProvider client={new QueryClient()}><EventUnavailableScreen /></QueryClientProvider>);
        expect(await screen.findByRole("heading", {name: /Панель відкриється/})).toBeTruthy();
        expect(container.querySelector('[data-state-picture="notfound"]')).toBeNull();
        expect(screen.queryByRole("link", {name: "Змінити дату в картці заходу"})).toBeNull();
    });

    it("leads whoever may move the date to the event card", async () => {
        getCurrentUser.mockResolvedValue({ID: "u1", Email: "a@b.test"});
        getEventOpening.mockResolvedValue({EventID: "e1", AvailableFrom: later(), CreatedAt: new Date().toISOString(), CanChangeDate: true});
        renderScreen();
        expect((await screen.findByRole("link", {name: "Змінити дату в картці заходу"})).getAttribute("href")).toBe("/events/e1");
    });

    it("never asks about the opening for a guest", async () => {
        getCurrentUser.mockResolvedValue(null);
        renderScreen();
        await screen.findByRole("link", {name: "Увійти"});
        expect(getEventOpening).not.toHaveBeenCalled();
    });

    it("offers no sign-in when the session check fails with a server answer", async () => {
        getCurrentUser.mockRejectedValue(Object.assign(new Error("500"), {status: 500}));
        renderScreen();
        await vi.waitFor(() => expect(getCurrentUser).toHaveBeenCalled());
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(screen.queryByRole("link", {name: "Увійти"})).toBeNull();
    });

    it("offers the sign-in when the session check cannot reach the API", async () => {
        getCurrentUser.mockRejectedValue(new TypeError("Failed to fetch"));
        renderScreen();
        expect(await screen.findByRole("link", {name: "Увійти"})).toBeTruthy();
    });

    it("forgets the remembered event branding when access is denied", async () => {
        window.localStorage.clear();
        writeCachedBrand({logo: "https://api.example.test/logo/a", favicon: "https://api.example.test/fav/a"});
        getCurrentUser.mockResolvedValue(null);
        renderScreen();
        expect(readCachedLogo()).toBeNull();
        expect(window.localStorage.length).toBe(0);
    });
});
