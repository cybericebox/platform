// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {PublicEventInfo} from "@/api/publicEventInfo";

vi.mock("@/utils/origins", () => ({showIntegrity: true, adminOrigin: "", idOrigin: "https://id.example.test", mainOrigin: "https://example.test", apiOrigin: "", eventOrigin: () => ""}));
const nav = vi.hoisted(() => ({path: "/manage", replace: vi.fn()}));
vi.mock("next/navigation", () => ({usePathname: () => nav.path, useRouter: () => ({replace: nav.replace})}));
// the event's header around «no access» has its own tests
vi.mock("../GuestShell", async importOriginal => ({...await importOriginal<object>(), GuestShell: ({event, children}: {event: {Name: string}; children: React.ReactNode}) => <><header data-testid="event-header">{event.Name}</header>{children}</>}));
vi.mock("@/api/clientAuth", () => ({getCurrentUser: vi.fn(async () => ({ID: "u1", Email: "mod@b.test"}))}));
vi.mock("@/api/authAPI", () => ({signOut: vi.fn()}));
const getManageAccess = vi.fn();
vi.mock("@/api/manage", () => ({
    getManageAccess: (...args: unknown[]) => getManageAccess(...args),
    getManagePages: vi.fn(async () => []),
    ManageApiError: class extends Error {constructor(readonly status: number) {super(`x${status}`);}},
}));

vi.mock("./analytics/useAnalyticsAccess", () => ({useAnalyticsAccess: vi.fn(() => ({data: undefined}))}));
vi.mock("./setup/SetupChip", () => ({SetupCount: () => <span data-testid="setup-chip" />}));
vi.mock("../SiteBanners", () => ({SiteBannerBar: () => null}));
vi.mock("../ParticipantPreview", () => ({ParticipantPreviewEntry: () => <span data-testid="preview" />}));
vi.mock("./ManagerSideAccount", () => ({ManagerSideAccount: ({inbox}: {inbox: boolean}) => <span data-testid="account" data-inbox={String(inbox)} />}));
vi.mock("../EventNavigation", () => ({EventHeaderActions: ({inbox = true}: {inbox?: boolean}) => <span data-testid="header" data-inbox={String(inbox)} />}));
import {ManageApiError} from "@/api/manage";
import {ManagerShell} from "./ManagerShell";

const replace = vi.fn();
const original = window.location;
const event = {EventID: "e1", Name: "Захід", Tag: "ev", LogoURL: ""} as unknown as PublicEventInfo;

function renderShell() {
    Object.defineProperty(window, "location", {configurable: true, value: {href: "https://ev.example.test/manage/tasks?x=1", pathname: "/manage/tasks", replace}});
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    render(<QueryClientProvider client={client}><ManagerShell event={event}><p>page</p></ManagerShell></QueryClientProvider>);
}

afterEach(() => {
    cleanup();
    nav.path = "/manage"; nav.replace.mockReset();
    replace.mockReset();
    getManageAccess.mockReset();
    Object.defineProperty(window, "location", {configurable: true, value: original});
});

describe("ManagerShell access errors", () => {
    it.each([["pending", () => new Promise(() => {})], ["refused", () => Promise.reject(new ManageApiError(401))]])("shows the given fallback, with no loader or redirect, while the access check is %s", async (_, answer) => {
        getManageAccess.mockImplementation(answer);
        const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
        render(<QueryClientProvider client={client}><ManagerShell event={event} fallback={<p>fallback frame</p>}><p>page</p></ManagerShell></QueryClientProvider>);
        await vi.waitFor(() => expect(getManageAccess).toHaveBeenCalled());
        expect(screen.getByText("fallback frame")).toBeTruthy();
        expect(screen.queryByRole("status")).toBeNull();
        expect(replace).not.toHaveBeenCalled();
    });

    it("sends a visitor without a session straight to the sign-in with return_to on 401", async () => {
        getManageAccess.mockRejectedValue(new ManageApiError(401));
        renderShell();
        await vi.waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
        const target = new URL(replace.mock.calls[0][0] as string);
        expect(target.origin).toBe("https://id.example.test");
        expect(target.searchParams.get("return_to")).toBe("https://ev.example.test/manage/tasks?x=1");
        expect(screen.queryByRole("link", {name: "Увійти"})).toBeNull();
    });

    it("keeps the no-access screen of the manage feature for a 403 on a visible event, under the event's header, no redirect", async () => {
        getManageAccess.mockRejectedValue(new ManageApiError(403));
        renderShell();
        expect(await screen.findByRole("heading", {name: "Немає доступу до панелі заходу"})).toBeTruthy();
        expect(screen.getByText(/mod@b\.test/)).toBeTruthy();
        expect(replace).not.toHaveBeenCalled();
    });
});

describe("ManagerShell for a juror who is no organiser", () => {
    const juryAccess = {CanManage: false, CanExport: false, InfrastructureAllowed: false, Keys: ["event.read", "event.stats.sensitive.read", "event.verdicts.decide"]};
    it("leads the entry of the panel straight to fair play", async () => {
        getManageAccess.mockResolvedValue(juryAccess);
        nav.path = "/manage";
        renderShell();
        await vi.waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/manage/fairplay"));
        expect(screen.queryByText("page")).toBeNull();
    });
    it("shows the page of fair play, and a menu with only that page", async () => {
        getManageAccess.mockResolvedValue(juryAccess);
        nav.path = "/manage/fairplay";
        renderShell();
        expect(await screen.findByText("page")).toBeTruthy();
        expect(screen.getAllByText("Чесна гра").length).toBeGreaterThan(0);
        for (const name of ["Підготовка заходу", "Загальне", "Журнал дій", "Люди й команди", "Персонал"]) expect(screen.queryByText(name)).toBeNull();
        expect(screen.queryByText("Лише перегляд")).toBeNull();
        // The controls that would answer 403 are not shown: the setup chip, the preview and the bell.
        expect(screen.queryByTestId("setup-chip")).toBeNull();
        expect(screen.queryByTestId("preview")).toBeNull();
        expect(screen.getByTestId("account").getAttribute("data-inbox")).toBe("false");
    });
    it("shows the calm no-access screen on a direct address of another page", async () => {
        getManageAccess.mockResolvedValue(juryAccess);
        nav.path = "/manage/people";
        renderShell();
        expect(await screen.findByRole("heading", {name: "Немає доступу до цієї сторінки"})).toBeTruthy();
        expect(screen.getByRole("link", {name: "До чесної гри"}).getAttribute("href")).toBe("/manage/fairplay");
        expect(screen.queryByRole("button", {name: "Увійти іншим обліковим записом"})).toBeNull();
        expect(screen.queryByText("page")).toBeNull();
        expect(nav.replace).not.toHaveBeenCalled();
    });
    it("asks the platform for nothing beyond the access answer and the page of fair play", async () => {
        getManageAccess.mockResolvedValue(juryAccess);
        nav.path = "/manage/fairplay";
        renderShell();
        await screen.findByText("page");
        const {getManagePages} = await import("@/api/manage");
        expect(getManagePages).not.toHaveBeenCalled();
    });
    it("leaves the panel of an organiser as it was: the entry stays, every page shows", async () => {
        getManageAccess.mockResolvedValue({CanManage: true, CanExport: true, InfrastructureAllowed: true, Keys: [...juryAccess.Keys, "event.settings.read", "event.staff.read"]});
        nav.path = "/manage/staff";
        renderShell();
        expect(await screen.findByText("page")).toBeTruthy();
        // the preparation and the participant preview stand in the top bar, not in the menu
        expect(screen.queryByText("Підготовка заходу")).toBeNull();
        expect(screen.getByTestId("preview")).toBeTruthy();
        expect(screen.getAllByText("Персонал").length).toBeGreaterThan(1);
        expect(screen.getByTestId("account").getAttribute("data-inbox")).toBe("true");
        expect(screen.getByTestId("setup-chip")).toBeTruthy();
        expect(nav.replace).not.toHaveBeenCalled();
    });
});
