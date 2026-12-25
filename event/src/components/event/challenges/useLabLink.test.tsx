// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider, skipToken, useQuery} from "@tanstack/react-query";
import type {LabLifecycle} from "@/api/labLifecycle";
import {runningLab, completedLab, runtimeFixture} from "@/test/labLifecycle";
import {ownBoardSchema, type OwnBoard, type OwnChallenge} from "@/api/participantChallenges";
import {reconcileChallenges} from "./labLifecycleCache";
import {fixtureChallenge} from "./fixtures/challengeFixture";
import {ApiErrorCode} from "@/api/apiErrors";

const openLink = vi.fn();
vi.mock("@/api/participantChallenges", async importOriginal => ({...await importOriginal<typeof import("@/api/participantChallenges")>(), openLabLink: (...args: unknown[]) => openLink(...args)}));

const {useLabLink, labLinkErrorMessage, PopupBlockedError} = await import("./useLabLink");
const {ParticipantChallengeError} = await import("@/api/participantChallenges");

function Probe({challengeID = "c1", moderators = false, lifecycle, destinationURL}: {challengeID?: string; moderators?: boolean; lifecycle?: LabLifecycle; destinationURL?: string}) {
    const {state, busyKey, open, retry} = useLabLink("e", challengeID, moderators, lifecycle);
    return <>
        <button onClick={() => open("web", 80, destinationURL)}>open</button>
        <button onClick={retry}>retry</button>
        <output>{state.status}|{busyKey ?? ""}</output>
    </>;
}
const client = new QueryClient();
const originalRender = render;
function renderProbe(ui: React.ReactNode) { return originalRender(ui, {wrapper: ({children}) => <QueryClientProvider client={client}>{children}</QueryClientProvider>}); }
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

type FakeTab = {location: {href: string}; close: ReturnType<typeof vi.fn>; opener: unknown};
let tab: FakeTab;
let windowOpen: ReturnType<typeof vi.fn>;
// Every form the page submits, read at submit time (the form is removed right after).
type Submitted = {method: string; action: string; target: string; fields: Record<string, string>; inDocument: boolean};
let submitted: Submitted[];

beforeEach(() => {
    tab = {location: {href: "about:blank"}, close: vi.fn(), opener: "self"};
    windowOpen = vi.fn(() => tab);
    vi.stubGlobal("open", windowOpen);
    submitted = [];
    vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(function (this: HTMLFormElement) {
        submitted.push({method: this.method, action: this.action, target: this.target, inDocument: this.isConnected,
            fields: Object.fromEntries([...new FormData(this).entries()].map(([name, value]) => [name, String(value)]))});
    });
    openLink.mockResolvedValue({url: "https://web-abc123.labs.test/_auth", grant: "g", expiresAt: 0});
});
afterEach(() => { cleanup(); client.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); openLink.mockReset(); });

describe("useLabLink", () => {
    it("opens the tab synchronously in the click, then posts the fresh grant into it", async () => {
        let resolve: (value: unknown) => void = () => {};
        openLink.mockReturnValue(new Promise(r => { resolve = r; }));
        renderProbe(<Probe />);
        fireEvent.click(screen.getByText("open"));
        // The tab exists before the request answers, so the browser allows it.
        expect(windowOpen).toHaveBeenCalledWith("about:blank", expect.stringMatching(/^cib-lab-./));
        expect(submitted).toHaveLength(0);
        expect(tab.opener).toBeNull();
        expect(tab.location.href).toBe("about:blank");
        expect(screen.getByRole("status").textContent).toBe("pending|web:80");
        const name = windowOpen.mock.calls[0][1];
        await act(async () => { resolve({url: "https://web-abc123.labs.test/_auth", grant: "g", expiresAt: 0}); await Promise.resolve(); });
        await flush();
        // The grant goes in a post body into the named tab; the tab itself is never navigated to a link.
        expect(submitted).toEqual([{method: "post", action: "https://web-abc123.labs.test/_auth", target: name, inDocument: true, fields: {grant: "g", next: "/"}}]);
        expect(tab.location.href).toBe("about:blank");
        expect(document.querySelector("form")).toBeNull();
        expect(screen.getByRole("status").textContent).toBe("idle|");
        expect(openLink).toHaveBeenCalledWith("e", "c1", "web", 80, false);
    });

    it("asks for the screen of a virtual machine and names the screen when it cannot open", async () => {
        function ScreenProbe() {
            const {state, open} = useLabLink("e", "c1");
            return <><button onClick={() => open("desktop", 0, undefined, true)}>screen</button><output>{state.status === "error" ? labLinkErrorMessage(state.error, state.screen) : state.status}</output></>;
        }
        openLink.mockRejectedValue(new Error("no screen"));
        renderProbe(<ScreenProbe />);
        fireEvent.click(screen.getByText("screen")); await flush();
        expect(openLink).toHaveBeenCalledWith("e", "c1", "desktop", 0, false, undefined, true);
        expect(screen.getByRole("status").textContent).toBe("Екран недоступний. Спробуйте трохи пізніше.");
        expect(tab.close).toHaveBeenCalled();
    });

    it("uses a different tab name on every click", async () => {
        renderProbe(<Probe />);
        fireEvent.click(screen.getByText("open")); await flush();
        fireEvent.click(screen.getByText("open")); await flush();
        expect(submitted).toHaveLength(2);
        expect(submitted[0].target).not.toBe(submitted[1].target);
        expect(windowOpen.mock.calls.map(call => call[1])).toEqual(submitted.map(form => form.target));
    });

    it("keeps the grant out of every URL, the tab location and the form action", async () => {
        openLink.mockResolvedValue({url: "https://web-abc123.labs.test/_auth", grant: "secret.jws.value", expiresAt: 0});
        renderProbe(<Probe destinationURL="https://web-abc123.labs.test/panel?x=1" />);
        fireEvent.click(screen.getByText("open")); await flush();
        expect(submitted).toHaveLength(1);
        expect(submitted[0].fields.grant).toBe("secret.jws.value");
        expect(submitted[0].action).not.toContain("secret");
        expect(submitted[0].action).not.toContain("?");
        expect(tab.location.href).toBe("about:blank");
        expect(windowOpen.mock.calls.every(call => !String(call[0]).includes("secret") && !String(call[1]).includes("secret"))).toBe(true);
    });

    it("closes the tab and posts nothing when the answer carries no grant", async () => {
        openLink.mockResolvedValue({url: "https://web-abc123.labs.test/_auth", grant: "", expiresAt: 0});
        renderProbe(<Probe />);
        fireEvent.click(screen.getByText("open")); await flush();
        expect(submitted).toHaveLength(0);
        expect(tab.close).toHaveBeenCalled();
        expect(screen.getByRole("status").textContent).toBe("error|");
    });

    it("closes the tab and posts nothing when the endpoint is not https with exactly the path /_auth", async () => {
        for (const url of ["https://web-abc123.labs.test/_auth?grant=x", "https://web-abc123.labs.test/_auth#x", "https://web-abc123.labs.test/other", "https://web-abc123.labs.test/", "http://web-abc123.labs.test/_auth", "javascript:alert(1)", "https://u:p@web-abc123.labs.test/_auth"]) {
            openLink.mockResolvedValue({url, grant: "g", expiresAt: 0});
            renderProbe(<Probe />);
            fireEvent.click(screen.getByText("open")); await flush();
            cleanup();
        }
        expect(submitted).toHaveLength(0);
        expect(tab.close).toHaveBeenCalledTimes(7);
    });

    it("fetches a new link on every click and keeps none", async () => {
        renderProbe(<Probe moderators />);
        fireEvent.click(screen.getByText("open"));
        await flush();
        fireEvent.click(screen.getByText("open"));
        await flush();
        expect(openLink).toHaveBeenCalledTimes(2);
        expect(openLink).toHaveBeenLastCalledWith("e", "c1", "web", 80, true);
    });

    it("closes the blank tab and shows the error when the link cannot be fetched, retry asks again", async () => {
        openLink.mockRejectedValueOnce(new ParticipantChallengeError(503, ApiErrorCode.InfrastructureUnavailable));
        renderProbe(<Probe />);
        fireEvent.click(screen.getByText("open"));
        await flush();
        expect(tab.close).toHaveBeenCalled();
        expect(screen.getByRole("status").textContent).toBe("error|");
        fireEvent.click(screen.getByText("retry"));
        await flush();
        expect(openLink).toHaveBeenCalledTimes(2);
        expect(submitted).toHaveLength(1);
    });

    it("reports a blocked popup without asking the server", async () => {
        windowOpen.mockReturnValue(null);
        renderProbe(<Probe />);
        fireEvent.click(screen.getByText("open"));
        await flush();
        expect(openLink).not.toHaveBeenCalled();
        expect(screen.getByRole("status").textContent).toBe("error|");
    });

    it("does nothing without a task", async () => {
        renderProbe(<Probe challengeID="" />);
        fireEvent.click(screen.getByText("open"));
        await flush();
        expect(windowOpen).not.toHaveBeenCalled();
    });
});

describe("labLinkErrorMessage", () => {
    it("maps the known server errors and a blocked popup", () => {
        expect(labLinkErrorMessage(new ParticipantChallengeError(503, ApiErrorCode.InfrastructureUnavailable))).toContain("Інфраструктура");
        expect(labLinkErrorMessage(new ParticipantChallengeError(409, ApiErrorCode.StandLabClientMissing))).toContain("доступ");
        expect(labLinkErrorMessage(new PopupBlockedError())).toContain("вікно");
        expect(labLinkErrorMessage(new Error("x"))).toBe("Не вдалося відкрити доступ до сервісу.");
    });
});

describe("late lab link fences", () => {
    it.each([
        {challengeID: "c1", lifecycle: completedLab},
        {challengeID: "c2", lifecycle: runningLab},
        {challengeID: "c1", lifecycle: {...runningLab, Revision: "9007199254740995"}},
        {challengeID: "c1", lifecycle: {...runningLab, ID: "00000000-0000-4000-8000-000000000101"}},
    ])("closes a pending blank tab on scope change and cannot retry the old request %j", async next => {
        let resolve!: (v: unknown) => void;
        openLink.mockReturnValue(new Promise(r => {resolve = r;}));
        const view = renderProbe(<Probe lifecycle={runningLab} />);
        fireEvent.click(screen.getByText("open"));
        view.rerender(<Probe {...next} />);
        expect(tab.close).toHaveBeenCalled();
        await act(async () => {resolve({url: "https://old.test/_auth", grant: "g", expiresAt: 0, labID: runningLab.ID, revision: runningLab.Revision});});
        expect(tab.location.href).toBe("about:blank");
        fireEvent.click(screen.getByText("retry"));
        expect(openLink).toHaveBeenCalledTimes(1);
    });
    it.each([completedLab, {...runningLab, RuntimeState: "preparing" as const}, {...runningLab, RuntimeState: "unavailable" as const}])("never opens a window for known inaccessible lifecycle %j", lifecycle => {
        renderProbe(<Probe lifecycle={lifecycle} />);
        fireEvent.click(screen.getByText("open"));
        expect(windowOpen).not.toHaveBeenCalled();
    });
    it.each([{labID: runningLab.ID, revision: "1"}, {labID: null, revision: null}, {labID: "other", revision: runningLab.Revision}])("rejects a reply without the requested generation %j", async fields => {
        openLink.mockResolvedValue({url: "https://old.test/_auth", grant: "g", expiresAt: 0, ...fields});
        renderProbe(<Probe lifecycle={runningLab} />);
        fireEvent.click(screen.getByText("open")); await flush();
        expect(tab.location.href).toBe("about:blank"); expect(tab.close).toHaveBeenCalled();
    });
    it("navigates a matching current generation", async () => {
        openLink.mockResolvedValue({url: "https://fresh.test/_auth", grant: "g", expiresAt: 0, labID: runningLab.ID, revision: runningLab.Revision});
        renderProbe(<Probe lifecycle={runningLab} />); fireEvent.click(screen.getByText("open")); await flush();
        expect(submitted).toHaveLength(1); expect(submitted[0].action).toBe("https://fresh.test/_auth"); expect(tab.close).not.toHaveBeenCalled();
    });
    it("closes legacy requests when lifecycle appears", async () => {
        let resolve!: (v: unknown) => void; openLink.mockReturnValue(new Promise(r => {resolve = r;}));
        const view = renderProbe(<Probe />); fireEvent.click(screen.getByText("open")); view.rerender(<Probe lifecycle={runningLab} />);
        await act(async () => {resolve({url: "https://old.test/_auth", grant: "g", expiresAt: 0});});
        expect(tab.location.href).toBe("about:blank"); expect(tab.close).toHaveBeenCalled();
    });
    it("closes pending windows on unmount", async () => {
        let resolve!: (v: unknown) => void; openLink.mockReturnValue(new Promise(r => {resolve = r;}));
        const view = renderProbe(<Probe lifecycle={runningLab} />); fireEvent.click(screen.getByText("open")); view.unmount();
        expect(tab.close).toHaveBeenCalled(); await act(async () => {resolve({url: "https://old.test/_auth", grant: "g", expiresAt: 0, labID: runningLab.ID, revision: runningLab.Revision});});
        expect(tab.location.href).toBe("about:blank");
    });
    it("closes pending windows on session cache removal", async () => {
        client.setQueryData(["event-lab-lifecycle", "participant", "e", runningLab.ID], runningLab);
        let resolve!: (v: unknown) => void; openLink.mockReturnValue(new Promise(r => {resolve = r;}));
        renderProbe(<Probe lifecycle={runningLab} />); fireEvent.click(screen.getByText("open")); await act(async () => {client.clear();});
        expect(tab.close).toHaveBeenCalled(); await act(async () => {resolve({url: "https://old.test/_auth", grant: "g", expiresAt: 0, labID: runningLab.ID, revision: runningLab.Revision});});
        expect(tab.location.href).toBe("about:blank"); fireEvent.click(screen.getByText("retry")); expect(openLink).toHaveBeenCalledTimes(1);
    });
});

it("fences a shared cache closure before React can render the new lifecycle", async () => {
    const key = ["event-lab-lifecycle", "participant", "e", runningLab.ID]; client.setQueryData(key, runningLab);
    let resolve!: (v: unknown) => void; openLink.mockReturnValue(new Promise(r => {resolve = r;}));
    renderProbe(<Probe lifecycle={runningLab} />); fireEvent.click(screen.getByText("open"));
    await act(async () => {client.setQueryData(key, completedLab); resolve({url: "https://old.test/_auth", grant: "g", expiresAt: 0, labID: runningLab.ID, revision: runningLab.Revision});});
    expect(tab.location.href).toBe("about:blank"); expect(tab.close).toHaveBeenCalled();
    fireEvent.click(screen.getByText("retry")); expect(openLink).toHaveBeenCalledTimes(1);
});
it.each([403, 409])("refreshes only affected board/runtime after an access denial %s", async status => {
    const board = vi.fn(async () => boardValue(runningLab, false)); const runtime = vi.fn(async () => ({})); const other = vi.fn(async () => ({}));
    await client.fetchQuery({queryKey: ["event-own-challenges", "e"], queryFn: board});
    await client.fetchQuery({queryKey: ["event-challenge-lab", "participant", "e", fixtureChallenge.EventChallengeID], queryFn: runtime});
    await client.fetchQuery({queryKey: ["event-own-challenges", "other"], queryFn: other});
    openLink.mockRejectedValue(new ParticipantChallengeError(status, ApiErrorCode.TeamNotAdmitted));
    renderProbe(<Probe challengeID={fixtureChallenge.EventChallengeID} lifecycle={runningLab} />); fireEvent.click(screen.getByText("open")); await flush();
    expect(tab.location.href).toBe("about:blank"); expect(tab.close).toHaveBeenCalled();
    expect(board).toHaveBeenCalledTimes(2); expect(runtime).toHaveBeenCalledTimes(2); expect(other).toHaveBeenCalledTimes(1);
});

it("closes a legacy blank tab when the same task runtime first publishes Lab before rerender", async () => {
    const key = ["event-challenge-lab", "participant", "e", "c1"];
    client.setQueryData(key, {Lab: null});
    let resolve!: (v: unknown) => void; openLink.mockReturnValue(new Promise(r => {resolve = r;}));
    renderProbe(<Probe />); fireEvent.click(screen.getByText("open"));
    await act(async () => {client.setQueryData(key, {Lab: runningLab}); resolve({url: "https://old.test/_auth", grant: "g", expiresAt: 0, labID: null, revision: null});});
    expect(tab.location.href).toBe("about:blank"); expect(tab.close).toHaveBeenCalled();
    fireEvent.click(screen.getByText("retry")); expect(openLink).toHaveBeenCalledTimes(1);
});

const replacementLab = {...runningLab, ID: "00000000-0000-4000-8000-000000000101", Revision: "1"};
function boardValue(lab: LabLifecycle | null, moderators: boolean): OwnBoard | OwnChallenge[] {
    const board = ownBoardSchema.parse({ServerNow: "2026-10-08T12:00:00Z", Challenges: [{...fixtureChallenge, Lab: lab}]});
    return moderators ? board.Challenges : board;
}
function BoardProbe({moderators}: {moderators: boolean}) {
    const board = useQuery<OwnBoard | OwnChallenge[]>({queryKey: [moderators ? "event-moderators-board" : "event-own-challenges", "e"], queryFn: skipToken, enabled: false});
    const tasks = Array.isArray(board.data) ? board.data : board.data?.Challenges;
    return <Probe challengeID={fixtureChallenge.EventChallengeID} moderators={moderators} lifecycle={tasks?.[0]?.Lab ?? undefined} />;
}
it.each([false, true])("closed canonical B refuses a window despite cached raw ready A (moderators=%s)", moderators => {
    client.setQueryData(["event-challenge-lab", moderators ? "moderators" : "participant", "e", "c1"], runtimeFixture);
    renderProbe(<Probe moderators={moderators} lifecycle={{...replacementLab, LogicalClosed: true, CloseReason: "solved", RuntimeState: "closed"}} />);
    fireEvent.click(screen.getByText("open")); expect(windowOpen).not.toHaveBeenCalled(); expect(openLink).not.toHaveBeenCalled();
});
it("ready canonical B waits when cached raw access still belongs to A", () => {
    client.setQueryData(["event-challenge-lab", "participant", "e", "c1"], runtimeFixture);
    renderProbe(<Probe lifecycle={replacementLab} />); fireEvent.click(screen.getByText("open"));
    expect(windowOpen).not.toHaveBeenCalled(); expect(openLink).not.toHaveBeenCalled();
});
it.each([false, true])("board publication of canonical B fences A before observer rerender (moderators=%s)", async moderators => {
    const mode = moderators ? "moderators" : "participant"; const boardKey = [moderators ? "event-moderators-board" : "event-own-challenges", "e"];
    client.setQueryData(boardKey, boardValue(runningLab, moderators));
    client.setQueryData(["event-lab-lifecycle", mode, "e", runningLab.ID], runningLab);
    client.setQueryData(["event-challenge-lab", mode, "e", fixtureChallenge.EventChallengeID], runtimeFixture);
    let resolve!: (v: unknown) => void; openLink.mockReturnValue(new Promise(r => {resolve = r;}));
    renderProbe(<BoardProbe moderators={moderators} />); fireEvent.click(screen.getByText("open"));
    await act(async () => {
        const closed = {...replacementLab, LogicalClosed: true, CloseReason: "solved" as const, RuntimeState: "closed" as const};
        client.setQueryData(["event-lab-lifecycle", mode, "e", closed.ID], closed);
        client.setQueryData(boardKey, boardValue(closed, moderators));
        expect(tab.close).toHaveBeenCalled();
        resolve({url: "https://old.test/_auth", grant: "g", expiresAt: 0, labID: runningLab.ID, revision: runningLab.Revision});
    });
    expect(tab.location.href).toBe("about:blank"); fireEvent.click(screen.getByText("retry")); expect(openLink).toHaveBeenCalledTimes(1);
});
it.each([false, true])("first canonical board Lab fences a pending legacy link (moderators=%s)", async moderators => {
    const mode = moderators ? "moderators" : "participant"; const boardKey = [moderators ? "event-moderators-board" : "event-own-challenges", "e"];
    client.setQueryData(boardKey, boardValue(null, moderators));
    client.setQueryData(["event-challenge-lab", mode, "e", fixtureChallenge.EventChallengeID], {...runtimeFixture, Lab: null});
    let resolve!: (v: unknown) => void; openLink.mockReturnValue(new Promise(r => {resolve = r;}));
    renderProbe(<BoardProbe moderators={moderators} />); fireEvent.click(screen.getByText("open"));
    await act(async () => {client.setQueryData(boardKey, boardValue(replacementLab, moderators)); resolve({url: "https://legacy.test/_auth", grant: "g", expiresAt: 0, labID: null, revision: null});});
    expect(tab.location.href).toBe("about:blank"); expect(tab.close).toHaveBeenCalled(); fireEvent.click(screen.getByText("retry")); expect(openLink).toHaveBeenCalledTimes(1);
});

it("a current board without the active task cannot authorize the old pending access", async () => {
    const key = ["event-own-challenges", "e"];
    client.setQueryData(key, boardValue(runningLab, false));
    client.setQueryData(["event-challenge-lab", "participant", "e", fixtureChallenge.EventChallengeID], runtimeFixture);
    let resolve!: (v: unknown) => void; openLink.mockReturnValue(new Promise(r => {resolve = r;}));
    renderProbe(<BoardProbe moderators={false} />); fireEvent.click(screen.getByText("open"));
    await act(async () => {client.setQueryData(key, ownBoardSchema.parse({ServerNow: "2026-10-08T12:00:00Z", Challenges: []})); resolve({url: "https://old.test/_auth", grant: "g", expiresAt: 0, labID: runningLab.ID, revision: runningLab.Revision});});
    expect(tab.location.href).toBe("about:blank"); expect(tab.close).toHaveBeenCalled();
});


it("fences a pending ready Lab link synchronously when its returnable stage closes, before modal rerender", async () => {
    const board = boardValue(runningLab, false) as OwnBoard;
    const stageID = "00000000-0000-4000-8000-000000000666";
    const stage = {ID: stageID, Name: "Stage", OpensAt: "2026-10-08T10:00:00Z", ClosesAt: "2026-10-08T12:00:00Z", State: "open" as const};
    board.Challenges[0].StageID = stageID; board.Stages = [stage];
    client.setQueryData(["event-own-challenges", "e"], board);
    client.setQueryData(["event-lab-lifecycle", "participant", "e", runningLab.ID], runningLab);
    client.setQueryData(["event-challenge-lab", "participant", "e", fixtureChallenge.EventChallengeID], runtimeFixture);
    let resolve!: (v: unknown) => void; openLink.mockReturnValue(new Promise(r => {resolve = r;}));
    renderProbe(<BoardProbe moderators={false} />); fireEvent.click(screen.getByText("open"));
    await act(async () => {
        client.setQueryData(["event-own-challenges", "e"], {...board, Stages: [{...stage, State: "closed"}]});
        expect(tab.close).toHaveBeenCalled();
        resolve({url: "https://old-stage.test/_auth", grant: "g", expiresAt: 0, labID: runningLab.ID, revision: runningLab.Revision});
    });
    expect(tab.location.href).toBe("about:blank");
    fireEvent.click(screen.getByText("retry")); expect(openLink).toHaveBeenCalledTimes(1);
});


it.each([false, true])("a known terminal pin fences links after an identityless legacy board/runtime (moderators=%s)", async moderators => {
    const mode = moderators ? "moderators" : "participant";
    const key = [moderators ? "event-moderators-board" : "event-own-challenges", "e"];
    const known = reconcileChallenges(client, mode, "e", [{...fixtureChallenge, Lab: completedLab}]);
    const make = (rows: OwnChallenge[]) => moderators ? rows : {...ownBoardSchema.parse({ServerNow: "now"}), Challenges: rows};
    client.setQueryData(key, make(known));
    client.setQueryData(["event-challenge-lab", mode, "e", fixtureChallenge.EventChallengeID], {...runtimeFixture, Lab: null});
    const ui = renderProbe(<BoardProbe moderators={moderators} />);
    await act(async () => {client.setQueryData(key, make([{...fixtureChallenge, Lab: null}]));});
    fireEvent.click(screen.getByText("open"));
    expect(windowOpen).not.toHaveBeenCalled(); expect(openLink).not.toHaveBeenCalled();
    ui.unmount();
});

it("posts the composed path, query and fragment as the next field, never in the endpoint URL", async () => {
    renderProbe(<Probe destinationURL="https://web-abc123.labs.test/panel?x=1&y=2#section" />);
    fireEvent.click(screen.getByText("open"));await flush();
    expect(submitted).toHaveLength(1);
    const url=new URL(submitted[0].action);
    expect(url.origin).toBe("https://web-abc123.labs.test");expect(url.pathname).toBe("/_auth");expect(url.search).toBe("");expect(url.hash).toBe("");
    expect(submitted[0].fields).toEqual({grant: "g", next: "/panel?x=1&y=2#section"});
});
it("refuses a changed proxy origin instead of silently opening the wrong target", async () => {
    renderProbe(<Probe destinationURL="https://other.test/panel"/>);fireEvent.click(screen.getByText("open"));await flush();
    expect(tab.close).toHaveBeenCalled();expect(submitted).toHaveLength(0);expect(screen.getByRole("status").textContent).toBe("error|");
});
