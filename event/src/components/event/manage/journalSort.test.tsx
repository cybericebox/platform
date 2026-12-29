// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

vi.mock("next/navigation", () => ({useRouter: () => ({replace: vi.fn()}), useSearchParams: () => new URLSearchParams(window.location.search)}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "01a0d498-32b3-7a38-8355-30cc209f56ab", Participation: 1, LogoURL: null}, canManage: true})}));
vi.mock("@/utils/origins", async original => ({...(await original() as object), apiOrigin: "https://api.test", requireApiOrigin: () => "https://api.test"}));

import {AttemptsManager} from "./AttemptsManager";
import {MailJournal} from "./MailJournal";
import {newestFirst, serverSort} from "./journalSort";
import {clearPageCache} from "@host/lib/pageCache";

const uuid = (n: number) => `0190c6a4-0000-7000-8000-0000000001${String(n).padStart(2, "0")}`;
const attempt = (n: number, team: string) => ({
    ID: uuid(n), EventTeamID: uuid(50), TeamName: team, TeamChallengeID: uuid(51), EventChallengeID: uuid(51), ChallengeName: "Warmup",
    EventExerciseID: uuid(51), UserID: uuid(52), ParticipantName: "Olena", Answer: "x", ExpectedFlag: "y",
    AutomaticCorrect: false, Decision: "automatic", DecisionReason: null, DecidedBy: null, DecidedAt: null, Correct: false, ReceivedAt: "2026-09-29T07:30:00Z", Points: null,
});
const mail = (n: number) => ({
    ID: uuid(n), NotificationType: "participant.event.finished", Status: "done", CreatedAt: "2026-09-29T07:30:00Z", UpdatedAt: "2026-09-29T07:30:00Z", RecipientEmail: `user${n}@example.com`,
    Targets: [{Channel: "email", Status: "done", Attempts: 1, Transport: "platform", Recipient: `user${n}@example.com`, UpdatedAt: "2026-09-29T07:30:00Z"}],
});

// The server: the first page of the plain list has a further one; a sorted page answers only when released.
function server(list: string, plain: unknown, sorted: unknown) {
    const urls: URL[] = [];
    let release = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        const answer = (data: unknown) => new Response(JSON.stringify({Status: {Code: 0}, Data: data}), {status: 200});
        if (url.pathname.endsWith(list)) {
            urls.push(url);
            if (url.searchParams.has("sortBy")) { await held; return answer(sorted); }
            return answer(plain);
        }
        return answer(url.pathname.endsWith("/results") ? {Teams: []} : url.pathname.endsWith("/participants") ? {Items: [], Total: 0} : url.pathname.endsWith("/access") ? {Sections: true, Sensitive: false} : []);
    }) as typeof fetch;
    return {urls, release: () => release()};
}

const open = (page: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>{page}</QueryClientProvider>);

afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); clearPageCache(); window.localStorage.clear(); });

describe("journals sorted by the server", () => {
    it("sorts the attempts log from its first page, keeps the rows meanwhile and writes the order into the address", async () => {
        const api = server("/solution-attempts", {Items: [attempt(1, "Zulu")], Total: 80, NextCursor: uuid(1)}, {Items: [attempt(2, "Alpha")], Total: 80, NextCursor: "b3BhcXVl"});
        open(<AttemptsManager />);
        expect(await screen.findByText("Zulu")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        await waitFor(() => expect(api.urls.at(-1)!.searchParams.get("cursor")).toBe(uuid(1)));
        expect(api.urls.every(url => !url.searchParams.has("sortBy"))).toBe(true);

        const table = screen.getByRole("table");
        fireEvent.click(within(table).getByRole("button", {name: "Команда"}));
        await waitFor(() => expect(api.urls.at(-1)!.searchParams.get("sortBy")).toBe("team"));
        expect(api.urls.at(-1)!.searchParams.get("sortDir")).toBe("asc");
        expect(api.urls.at(-1)!.searchParams.has("cursor")).toBe(false);
        expect(screen.getByText("Zulu")).toBeTruthy();
        api.release();
        expect(await screen.findByText("Alpha")).toBeTruthy();
        expect(within(table).getByRole("columnheader", {name: /^Команда/}).getAttribute("aria-sort")).toBe("ascending");
        expect(window.location.search).toContain("sort=team");

        // The next page of the sorted list goes by the cursor the server gave.
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        await waitFor(() => expect(api.urls.at(-1)!.searchParams.get("cursor")).toBe("b3BhcXVl"));
    });

    it("opens the sending log in the order of the address and reverses it on a second click", async () => {
        window.history.replaceState(null, "", "/manage/notifications/journal?sort=recipient&dir=desc");
        const api = server("/mail/journal", {Items: [mail(1)], Total: 1}, {Items: [mail(2)], Total: 1});
        api.release();
        open(<MailJournal />);
        expect(await screen.findByText("user2@example.com")).toBeTruthy();
        expect(api.urls[0].searchParams.get("sortBy")).toBe("recipient");
        expect(api.urls[0].searchParams.get("sortDir")).toBe("desc");
        fireEvent.click(within(screen.getByRole("table")).getByRole("button", {name: "Отримувач"}));
        await waitFor(() => expect(api.urls.at(-1)!.searchParams.get("sortDir")).toBe("asc"));
    });

    it("takes a column the server does not know for the newest first", () => {
        expect(serverSort({key: "answer", desc: false}, ["time"])).toEqual(newestFirst);
    });
});
