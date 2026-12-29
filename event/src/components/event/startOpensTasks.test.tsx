// @vitest-environment jsdom
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {act, cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {challengeSchema} from "@/api/participantChallenges";
import {AppShell} from "./AppShell";
import {ChallengesBoard} from "./challenges/ChallengesBoard";

// The site of a participant who waits for the start, against a server with its own schedule.
const server = vi.hoisted(() => ({asked: [] as number[], startAt: 0, finishAt: 0, pressed: true, offline: false, ownTeam: 0, info: 0, refreshed: 0, approved: true, shown: null as {StartTime: string; FinishTime: string | null} | null}));
const started = () => server.pressed && Date.now() >= server.startAt;
const eventInfo = () => ({EventID: "e", Name: "Захід", Participation: 1, StartTime: new Date(server.startAt).toISOString(), FinishTime: server.finishAt ? new Date(server.finishAt).toISOString() : null, Status: started() ? 2 : 1});

const router = vi.hoisted(() => ({refresh: () => { server.refreshed += 1; }}));
vi.mock("next/navigation", () => ({usePathname: () => "/challenges", useRouter: () => router}));
vi.mock("@/api/clientAuth", () => ({
    getCurrentUser: async () => ({ID: "u1"}), getJoinStatus: async () => server.approved ? 2 : 0, getParticipation: async () => null,
    getOwnTeam: async () => { server.ownTeam += 1; return {ID: "t", Admitted: true, Formed: started(), MemberCount: 2}; },
}));
vi.mock("@/api/clientEventInfo", () => ({getClientEventInfo: async () => { server.info += 1; if (server.offline) throw new Error("down"); return eventInfo(); }}));
vi.mock("@/api/participantEventInfo", () => ({getParticipantEventInfo: async () => ({EventID: "e", BoardView: "tiles"})}));
// The original is read once, with the mock: a read inside a request would wait in real time, which the fake clock does not see.
vi.mock("@/api/participantChallenges", async importOriginal => { const original = await importOriginal<typeof import("@/api/participantChallenges")>(); return {...original, getOwnBoard: async () => {
    server.asked.push(Date.now());
    const {ParticipantChallengeError} = original;
    if (!started()) throw new ParticipantChallengeError(403, 1108);
    return {
    Challenges: [challengeSchema.parse({ID: "00000000-0000-4000-8000-000000000901", EventChallengeID: "00000000-0000-4000-8000-000000000001", Snapshot: {name: "Завдання 1", difficulty: "easy"}, Readiness: 2, SolvedAt: null, Points: 100, Order: 1, ModuleName: "Група"})],
    Stages: [], ServerNow: new Date().toISOString(), CurrentStage: null, NextOpensAt: null, NextChangeAt: null,
};}}; });
vi.mock("./GuestShell", async () => {
    const {ParticipantContext} = await import("./ParticipantShell");
    return {useGuestEvent: () => null, GuestShell: ({event, participant, children}: {event: never; participant?: never; children: React.ReactNode}) => { server.shown = event; return <ParticipantContext.Provider value={participant ?? null}>{children}</ParticipantContext.Provider>; }};
});
vi.mock("./EventServiceStatusGate", () => ({EventServiceStatusGate: () => null, APP_ROOT_ID: "app"}));
vi.mock("@/components/event/PrivateEventBootstrap", () => ({usePrivateEvent: () => null, PrivateEventBootstrap: () => null}));
vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => ({available: false, openVpn: () => {}}), EventVpnProvider: ({children}: {children: React.ReactNode}) => children}));
vi.mock("@/api/taskOpenedBeacon", () => ({reportTaskOpened: () => {}}));
vi.mock("@/components/event/EventCountdown", () => ({EventCountdown: () => null, CountdownClock: () => null}));
vi.mock("./EventLoading", () => ({EventLoading: () => <div>loading</div>}));

beforeEach(() => { vi.useFakeTimers(); server.asked = []; server.pressed = true; server.offline = false; server.ownTeam = 0; server.info = 0; server.refreshed = 0; server.approved = true; server.shown = null; server.finishAt = 0; server.startAt = Date.now() + 60_000; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const task = () => screen.queryByText("Завдання 1", {selector: ".ib-tile__name"});
const pass = async (ms: number) => { for (let left = ms; left > 0; left -= 500) await act(() => vi.advanceTimersByTimeAsync(Math.min(500, left))); };

async function open(beforeStart = true) {
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    render(<QueryClientProvider client={client}><AppShell event={eventInfo() as never} unavailable={false}><ChallengesBoard /></AppShell></QueryClientProvider>);
    await pass(1000);
    if (beforeStart) expect(task()).toBeNull();
}

it("opens the tasks by itself at the scheduled start", async () => {
    await open();
    await pass(65_000);
    expect(task()).toBeTruthy();
});

it("opens them when the organizer moved the start to now", async () => {
    server.startAt = Date.now() + 3_600_000;
    await open();
    server.startAt = Date.now() + 2_000;
    await pass(30_000);
    expect(task()).toBeTruthy();
});

it("opens them after a late press of the start button", async () => {
    server.pressed = false;
    server.startAt = Date.now() + 10_000;
    await open();
    await pass(120_000);
    expect(task()).toBeNull();
    server.pressed = true;
    server.startAt = Date.now() + 10_000;
    await pass(25_000);
    expect(task()).toBeTruthy();
});

it("opens them when the schedule could not be read", async () => {
    server.offline = true;
    await open();
    await pass(75_000);
    expect(task()).toBeTruthy();
});

const failure = () => screen.queryByRole("button", {name: "Спробувати ще раз"});

it("keeps waiting while the server has not started, whatever the browser clock says", async () => {
    server.pressed = false;
    server.startAt = Date.now() - 600_000;
    await open();
    await pass(60_000);
    expect(task()).toBeNull();
    expect(failure()).toBeNull();
    expect(document.querySelector('.event-scene[data-kind="before"]')).toBeTruthy();
    expect(server.asked.length).toBeLessThanOrEqual(8);
});

it("does not ask for the tasks in the very second of the start", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.75);
    await open();
    await pass(60_000);
    expect(server.asked).toEqual([]);
    await pass(2_000);
    expect(server.asked.length).toBeGreaterThan(0);
    expect(server.asked[0] - server.startAt).toBeGreaterThanOrEqual(1_000);
    vi.restoreAllMocks();
});

it("asks little while the start is far away", async () => {
    server.startAt = Date.now() + 3_600_000;
    await open();
    await pass(60_000);
    expect(server.info).toBeLessThanOrEqual(6);
    expect(server.ownTeam).toBe(1);
});

it("follows a finish the organizer moved while the event runs", async () => {
    server.startAt = Date.now() - 60_000;
    server.finishAt = Date.now() + 3_600_000;
    await open(false);
    expect(server.refreshed).toBe(0);
    server.finishAt = Date.now() + 7_200_000;
    await pass(37_000);
    expect(server.shown?.FinishTime).toBe(new Date(server.finishAt).toISOString());
    expect(server.refreshed).toBe(1);
    await pass(37_000);
    expect(server.refreshed).toBe(1);
});

it("follows a start moved later for someone who does not take part", async () => {
    server.approved = false;
    server.startAt = Date.now() + 3_600_000;
    await open();
    server.startAt = Date.now() + 7_200_000;
    await pass(20_000);
    expect(server.shown?.StartTime).toBe(new Date(server.startAt).toISOString());
    expect(server.refreshed).toBe(1);
});
