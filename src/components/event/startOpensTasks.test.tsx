// @vitest-environment jsdom
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {act, cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {challengeSchema} from "@/api/participantChallenges";
import {AppShell} from "./AppShell";
import {ChallengesBoard} from "./challenges/ChallengesBoard";

// The site of a participant who waits for the start, against a server with its own schedule.
const server = vi.hoisted(() => ({startAt: 0, pressed: true, offline: false, ownTeam: 0, info: 0}));
const started = () => server.pressed && Date.now() >= server.startAt;
const eventInfo = () => ({EventID: "e", Name: "Захід", Participation: 1, StartTime: new Date(server.startAt).toISOString(), FinishTime: null, Status: started() ? 2 : 1});

vi.mock("next/navigation", () => ({usePathname: () => "/challenges", useRouter: () => ({refresh: () => {}})}));
vi.mock("@/api/clientAuth", () => ({
    getCurrentUser: async () => ({ID: "u1"}), getJoinStatus: async () => 2, getParticipation: async () => null,
    getOwnTeam: async () => { server.ownTeam += 1; return {ID: "t", Admitted: true, Formed: started(), MemberCount: 2}; },
}));
vi.mock("@/api/clientEventInfo", () => ({getClientEventInfo: async () => { server.info += 1; if (server.offline) throw new Error("down"); return eventInfo(); }}));
vi.mock("@/api/participantEventInfo", () => ({getParticipantEventInfo: async () => ({EventID: "e", BoardView: "tiles"})}));
vi.mock("@/api/participantChallenges", async importOriginal => ({...await importOriginal<typeof import("@/api/participantChallenges")>(), getOwnBoard: async () => ({
    Challenges: started() ? [challengeSchema.parse({ID: "00000000-0000-4000-8000-000000000901", EventChallengeID: "00000000-0000-4000-8000-000000000001", Snapshot: {name: "Завдання 1", difficulty: "easy"}, Readiness: 2, SolvedAt: null, Points: 100, Order: 1, GroupID: "00000000-0000-4000-8000-000000000501", GroupName: "Група", GroupOrder: 1})] : [],
    Stages: [], ServerNow: new Date().toISOString(), CurrentStage: null, NextOpensAt: null, NextChangeAt: null,
})}));
vi.mock("./GuestShell", async () => {
    const {ParticipantContext} = await import("./ParticipantShell");
    return {useGuestEvent: () => null, GuestShell: ({participant, children}: {participant?: never; children: React.ReactNode}) => <ParticipantContext.Provider value={participant ?? null}>{children}</ParticipantContext.Provider>};
});
vi.mock("./EventServiceStatusGate", () => ({EventServiceStatusGate: () => null, APP_ROOT_ID: "app"}));
vi.mock("@/components/event/PrivateEventBootstrap", () => ({usePrivateEvent: () => null, PrivateEventBootstrap: () => null}));
vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => ({available: false, openVpn: () => {}}), EventVpnProvider: ({children}: {children: React.ReactNode}) => children}));
vi.mock("@/api/taskOpenedBeacon", () => ({reportTaskOpened: () => {}}));
vi.mock("@/components/event/EventCountdown", () => ({EventCountdown: () => null, CountdownClock: () => null}));
vi.mock("./EventLoading", () => ({EventLoading: () => <div>loading</div>}));

beforeEach(() => { vi.useFakeTimers(); server.pressed = true; server.offline = false; server.ownTeam = 0; server.info = 0; server.startAt = Date.now() + 60_000; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const task = () => screen.queryByText("Завдання 1", {selector: ".ib-tile__name"});
const pass = async (ms: number) => { for (let left = ms; left > 0; left -= 500) await act(() => vi.advanceTimersByTimeAsync(Math.min(500, left))); };

async function open() {
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    render(<QueryClientProvider client={client}><AppShell event={eventInfo() as never} unavailable={false}><ChallengesBoard /></AppShell></QueryClientProvider>);
    await pass(1000);
    expect(task()).toBeNull();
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

it("asks little while the start is far away", async () => {
    server.startAt = Date.now() + 3_600_000;
    await open();
    await pass(60_000);
    expect(server.info).toBeLessThanOrEqual(6);
    expect(server.ownTeam).toBe(1);
});
