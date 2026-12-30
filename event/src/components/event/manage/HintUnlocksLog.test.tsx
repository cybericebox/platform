// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {HintUnlocksRequest} from "@/api/manageChallenges";

const api = vi.hoisted(() => ({page: vi.fn()}));
const nav = vi.hoisted(() => ({search: ""}));
vi.mock("next/navigation", () => ({useSearchParams: () => new URLSearchParams(nav.search), usePathname: () => "/manage/attempts", useRouter: () => ({replace: vi.fn()})}));
vi.mock("@/api/manageChallenges", async original => ({...await original<typeof import("@/api/manageChallenges")>(), getHintUnlocksPage: (...args: unknown[]) => api.page(...args)}));
vi.mock("./ManagerShell", () => ({useManager: () => ({event: {EventID: "e1", Participation: 1}, canManage: true})}));
vi.mock("./journalShared", async original => ({...await original<typeof import("./journalShared")>(), useJournalOptions: () => ({teams: [], participants: [], challenges: []})}));

const {clearPageCache} = await import("@host/lib/pageCache");
const {HintUnlocksLog} = await import("./HintUnlocksLog");

const all = Array.from({length: 130}, (_, index) => ({TeamID: "t", TeamName: `Команда ${index + 1}`, EventChallengeID: "c", ChallengeName: "Мережа", HintID: `h${index}`, HintIndex: 0, UnlockedBy: "u", UnlockedByName: "Ірина", UnlockedAt: "2026-09-29T07:00:00Z", Cost: 5}));
const serve = async (_: string, {pageSize, cursor}: HintUnlocksRequest) => {
    const start = Number(cursor ?? 0);
    return {Items: all.slice(start, start + pageSize), Total: all.length, NextCursor: start + pageSize < all.length ? String(start + pageSize) : undefined};
};
const mount = () => render(<QueryClientProvider client={new QueryClient()}><HintUnlocksLog live={{stream: "live", aliveAt: 0, finished: false} as never} /></QueryClientProvider>);

afterEach(() => {cleanup(); clearPageCache(); nav.search = ""; window.history.replaceState(null, "", "/"); api.page.mockReset();});

describe("the log of opened hints", () => {
    it("reaches every opened hint past the first hundred, page by page", async () => {
        api.page.mockImplementation(serve);
        mount();
        expect(await screen.findByText("Команда 1")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        expect(await screen.findByText("Команда 51")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        expect(await screen.findByText("Команда 130")).toBeTruthy();
        expect(api.page).toHaveBeenLastCalledWith("e1", expect.objectContaining({pageSize: 50, cursor: "100", sortBy: "time", sortDir: "desc"}));
    });

    it("sends the search, the order and the days of the period as moments", async () => {
        const zone = process.env.TZ;
        process.env.TZ = "Europe/Kyiv";
        nav.search = new URLSearchParams({q: "Аль", sort: "cost", dir: "asc", "f.at": "between:2026-09-29,2026-09-29"}).toString();
        window.history.replaceState(null, "", `/?${nav.search}`);
        api.page.mockImplementation(serve);
        mount();
        await screen.findByText("Команда 1");
        expect(api.page).toHaveBeenLastCalledWith("e1", expect.objectContaining({search: "Аль", sortBy: "cost", sortDir: "asc", from: "2026-09-28T21:00:00.000Z", to: "2026-09-29T21:00:00.000Z"}));
        process.env.TZ = zone;
    });
});
