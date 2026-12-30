// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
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
const lifecycle = vi.hoisted(() => ({status: "published"}));
vi.mock("./ManagerTopBar", async original => ({...await original<object>(), EventState: () => <span data-testid="state" />}));
vi.mock("@/api/manage", () => ({
    getManageAccess: (...args: unknown[]) => getManageAccess(...args),
    getManagePages: vi.fn(async () => []),
    getManageLifecycle: vi.fn(async () => ({Status: lifecycle.status})),
    ManageApiError: class extends Error {constructor(readonly status: number) {super(`x${status}`);}},
}));

vi.mock("./analytics/useAnalyticsAccess", () => ({useAnalyticsAccess: vi.fn(() => ({data: undefined}))}));
vi.mock("./setup/SetupChip", () => ({SetupCount: () => <span data-testid="setup-chip" />}));
vi.mock("../SiteBanners", () => ({SiteBannerBar: () => null}));
vi.mock("../ViewAsEntry", () => ({ViewEventEntry: () => <span data-testid="preview" />}));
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

// jsdom is 1024 wide, a tablet, where the menu starts as icons: these cases are of a wide screen.
beforeEach(() => {vi.stubGlobal("matchMedia", (query: string) => ({matches: query.includes("min-width"), addEventListener: () => {}, removeEventListener: () => {}}));});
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

describe("ManagerShell when the access read does not answer", () => {
    it("shows the error with «try again», not an empty frame", async () => {
        getManageAccess.mockRejectedValue(new TypeError("Failed to fetch"));
        renderShell();
        expect(await screen.findByRole("button", {name: "Спробувати ще раз"})).toBeTruthy();
    });
});

describe("ManagerShell draws its menu whole", () => {
    it("keeps the loader while the analytics right and the state of the event are on their way", async () => {
        getManageAccess.mockResolvedValue({CanManage: true, CanExport: true, InfrastructureAllowed: false, Keys: ["event.read"]});
        const {getManageLifecycle} = await import("@/api/manage");
        let answer: (value: never) => void = () => {};
        vi.mocked(getManageLifecycle).mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
        renderShell();
        await vi.waitFor(() => expect(getManageLifecycle).toHaveBeenCalled());
        expect(screen.getByRole("status")).toBeTruthy();
        expect(screen.queryByRole("navigation")).toBeNull();
        answer({Status: "published"} as never);
        expect(await screen.findByText("page")).toBeTruthy();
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
        expect(screen.getAllByText("Порушення").length).toBeGreaterThan(0);
        for (const name of ["Підготовка заходу", "Загальне", "Журнал дій", "Люди й команди", "Персонал"]) expect(screen.queryByText(name)).toBeNull();
        expect(screen.queryByText("Лише перегляд")).toBeNull();
        // The controls that would answer 403 are not shown: the setup chip, the preview and the bell.
        expect(screen.queryByTestId("setup-chip")).toBeNull();
        expect(screen.queryByTestId("preview")).toBeNull();
        expect(screen.getByTestId("account").getAttribute("data-inbox")).toBe("false");
    });
    it("shows the calm no-access screen on a direct address of another page", async () => {
        getManageAccess.mockResolvedValue(juryAccess);
        nav.path = "/manage/participants";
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
        // the preparation is an item of the menu; the preview is an entry of its head
        expect(await screen.findByRole("link", {name: "Підготовка"})).toBeTruthy();
        expect(screen.getByTestId("preview")).toBeTruthy();
        expect(screen.getByRole("link", {name: "Персонал", hidden: true}).getAttribute("aria-current")).toBe("page");
        expect(screen.getByTestId("account").getAttribute("data-inbox")).toBe("true");
        expect(screen.getByTestId("setup-chip")).toBeTruthy();
        expect(nav.replace).not.toHaveBeenCalled();
    });
    it("counts nothing beside the preparation once the event is over", async () => {
        lifecycle.status = "finished";
        getManageAccess.mockResolvedValue({CanManage: true, CanExport: true, InfrastructureAllowed: false, Keys: ["event.settings.read"]});
        nav.path = "/manage";
        renderShell();
        expect(await screen.findByRole("link", {name: "Підготовка"})).toBeTruthy();
        expect(screen.queryByTestId("setup-chip")).toBeNull();
        lifecycle.status = "published";
    });
    it("keeps the preparation in the menu while the event runs", async () => {
        lifecycle.status = "started";
        getManageAccess.mockResolvedValue({CanManage: true, CanExport: true, InfrastructureAllowed: false, Keys: ["event.settings.read"]});
        nav.path = "/manage";
        renderShell();
        await screen.findByText("page");
        const {getManageLifecycle} = await import("@/api/manage");
        await vi.waitFor(() => expect(getManageLifecycle).toHaveBeenCalled());
        expect(await screen.findByRole("link", {name: "Підготовка"})).toBeTruthy();
        lifecycle.status = "published";
    });
});
