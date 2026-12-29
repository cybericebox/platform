// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const manager = vi.hoisted(() => ({canManage: true}));
const router = vi.hoisted(() => ({replace: vi.fn()}));
vi.mock("next/navigation", () => ({useRouter: () => router, useSearchParams: () => new URLSearchParams(window.location.search)}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "01a0d498-32b3-7a38-8355-30cc209f56ab", Participation: 1, LogoURL: null}, canManage: manager.canManage})}));
vi.mock("@/utils/origins", async original => ({...(await original() as object), apiOrigin: "https://api.test", requireApiOrigin: () => "https://api.test"}));

import {AttemptsManager} from "./AttemptsManager";
import {clearPageCache} from "@host/lib/pageCache";

// jsdom has no modal dialogs.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open"); };

const ids = {team: "0190c6a4-0000-7000-8000-000000000001", user: "0190c6a4-0000-7000-8000-000000000002", challenge: "0190c6a4-0000-7000-8000-000000000003"};
function attempt(n: number, extra: Record<string, unknown> = {}) {
    return {
        ID: `0190c6a4-0000-7000-8000-0000000001${String(n).padStart(2, "0")}`, EventTeamID: ids.team, TeamName: "Blue", TeamChallengeID: ids.challenge, EventChallengeID: ids.challenge,
        ChallengeName: "Warmup", EventExerciseID: ids.challenge, UserID: ids.user, ParticipantName: "Olena", AnswerAvailable: true,
        AutomaticCorrect: false, Decision: "automatic", DecisionReason: null, DecidedBy: null, DecidedAt: null, Correct: false, ReceivedAt: "2026-09-29T07:30:00Z", Points: null, ...extra,
    };
}

type Integrity = {sensitive: boolean; flags?: unknown; flagsFail?: boolean};

function mockApi(page: unknown, hints: unknown[] = [], integrity: Integrity = {sensitive: false}, preview?: unknown) {
    const calls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.endsWith("/manage/analytics/access")) return new Response(JSON.stringify({Status: {Code: 0}, Data: {Sections: true, Sensitive: integrity.sensitive}}), {status: 200});
        if (url.endsWith("/manage/analytics/integrity/flags")) return integrity.flagsFail ? new Response("{}", {status: 500}) : new Response(JSON.stringify({Status: {Code: 0}, Data: integrity.flags ?? []}), {status: 200});
        if (url.endsWith("/right-answer")) return new Response(JSON.stringify({Status: {Code: 0}, Data: {Answers: ["ICE{right}", "ICE{also}"]}}), {status: 200});
        if (url.endsWith("/answer")) return new Response(JSON.stringify({Status: {Code: 0}, Data: {Answer: "flag{a}"}}), {status: 200});
        if (url.endsWith("/solution-attempts/annul")) return new Response(JSON.stringify({Status: {Code: 0}, Data: {TeamID: ids.team, ChallengeID: ids.challenge, Rejected: 2}}), {status: 200});
        if (url.endsWith("/decision")) return new Response(JSON.stringify({Status: {Code: 0}, Data: {}}), {status: 200});
        if (url.includes("/question-corrections")) return preview ? new Response(JSON.stringify({Status: {Code: 0}, Data: url.endsWith("/preview") ? preview : {ID: ids.team, Preview: preview}}), {status: 200}) : new Response("{}", {status: 400});
        const data = url.includes("/solution-attempts") ? page : url.includes("/hint-unlocks") ? {Items: hints, Total: hints.length} : url.includes("/manage/results") ? {Teams: []} : url.includes("/participants") ? {Items: [], Total: 0} : [];
        return new Response(JSON.stringify({Status: {Code: 0}, Data: data}), {status: 200});
    }) as typeof fetch;
    return calls;
}

function renderManager(view: "attempts" | "hints" = "attempts") {
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><AttemptsManager view={view} /></QueryClientProvider>);
}

describe("Attempts log", () => {
    afterEach(() => { cleanup(); manager.canManage = true; router.replace.mockClear(); window.history.replaceState(null, "", "/"); clearPageCache(); window.localStorage.clear(); });

    it("keeps the table headers and footer with the empty state inside the body", async () => {
        mockApi({Items: [], Total: 0});
        renderManager();
        const table = screen.getByRole("table");
        expect(within(table).getByRole("columnheader", {name: /Бали/})).toBeTruthy();
        await waitFor(() => expect(within(table).getByText(/^Спроб ще немає\./)).toBeTruthy());
        expect(within(table).getByText(/^Спроб ще немає\./).closest("tbody")).toBeTruthy();
        expect(screen.getByText(/^Усього/)).toBeTruthy();
        expect(screen.getByRole("group", {name: "Фільтри"})).toBeTruthy();
    });

    it("shows how many attempts the team used out of the allowed ones", async () => {
        mockApi({Items: [attempt(1, {AttemptsAllowed: 5, AttemptsUsed: 3}), attempt(2, {AttemptsAllowed: null, AttemptsUsed: 7})], Total: 2});
        renderManager();
        const table = screen.getByRole("table");
        await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(3));
        expect(within(table).getByRole("columnheader", {name: /Хибні спроби/})).toBeTruthy();
        const rows = within(table).getAllByRole("row");
        expect(within(rows[1]).getByText("3 з 5")).toBeTruthy();
        // Without a limit the number of wrong ones alone.
        expect(within(rows[2]).getByText("7")).toBeTruthy();
    });

    it("lists attempts with result and points, the sent answer behind the eye in the row and in the panel", async () => {
        const calls = mockApi({Items: [attempt(1, {Correct: true, AutomaticCorrect: true, Points: 250}), attempt(2)], Total: 2});
        renderManager();
        const table = screen.getByRole("table");
        await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(3));
        const rows = within(table).getAllByRole("row");
        expect(within(rows[0]).getByRole("columnheader", {name: /Надіслана відповідь/})).toBeTruthy();
        expect(screen.getByPlaceholderText("Команда, завдання або відповідь")).toBeTruthy();
        expect(within(rows[1]).getByText("Зараховано")).toBeTruthy();
        expect(within(rows[1]).getByText("250")).toBeTruthy();
        expect(within(rows[2]).getByText("Не зараховано")).toBeTruthy();
        expect(within(rows[2]).getByText("—")).toBeTruthy();
        expect(calls.find(url => url.includes("/solution-attempts?"))).toContain("pageSize=50");
        // Nothing is asked before an eye is pressed; the eye of the row does not open the panel.
        expect(calls.some(url => url.endsWith("/answer"))).toBe(false);
        fireEvent.click(within(rows[2]).getByRole("button", {name: "Показати відповідь"}));
        expect(await within(rows[2]).findByText("flag{a}")).toBeTruthy();
        expect(within(rows[1]).queryByText("flag{a}")).toBeNull();
        expect(screen.queryByText("Правильна відповідь")).toBeNull();
        // The right answer is in the opened attempt only, behind its own eye.
        fireEvent.click(within(rows[1]).getByRole("button", {name: /Відкрити/}));
        expect(await screen.findByText("Правильна відповідь")).toBeTruthy();
        expect(within(table).queryByText("Правильна відповідь")).toBeNull();
        expect(calls.some(url => url.endsWith("/right-answer"))).toBe(false);
        expect(screen.queryByText(/ICE\{right\}/)).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Показати або сховати правильну відповідь"}));
        expect(await screen.findByText(/ICE\{right\}\s+ICE\{also\}/)).toBeTruthy();
        // Another row, and back: hidden again.
        for (const row of [rows[2], rows[1]]) {
            fireEvent.click(within(row).getByRole("button", {name: /Відкрити/}));
            await screen.findByRole("button", {name: "Показати або сховати правильну відповідь"});
            expect(screen.queryByText(/ICE\{right\}/)).toBeNull();
        }
    });

    it("hides an opened answer by itself after 30 seconds, each eye on its own clock, and keeps nothing of it", async () => {
        mockApi({Items: [attempt(1), attempt(2)], Total: 2});
        const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
        render(<QueryClientProvider client={client}><AttemptsManager view="attempts" /></QueryClientProvider>);
        const table = screen.getByRole("table");
        await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(3));
        const [, first, second] = within(table).getAllByRole("row");
        const eye = (row: HTMLElement) => within(row).getByRole("button", {name: /^(Показати|Сховати) відповідь$/});
        const held = () => JSON.stringify(client.getQueryCache().getAll().map(query => query.state.data ?? null)).includes("flag{a}");
        const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
        vi.useFakeTimers();
        try {
            fireEvent.click(eye(first));
            await wait(10_000);
            fireEvent.click(eye(second));
            await wait(19_000);
            expect(within(first).getByText("flag{a}")).toBeTruthy();
            expect(first.querySelector(".ib-answer__timer")).toBeTruthy();
            await wait(1_500);
            expect(within(first).queryByText("flag{a}")).toBeNull();
            expect(first.querySelector(".ib-answer__timer")).toBeNull();
            expect(within(second).getByText("flag{a}")).toBeTruthy();
            await wait(10_000);
            expect(within(second).queryByText("flag{a}")).toBeNull();
            await wait(1);
            expect(held()).toBe(false);

            // The eye hides at once; opening again starts the 30 seconds anew.
            fireEvent.click(eye(first));
            await wait(20_000);
            fireEvent.click(eye(first));
            await wait(1);
            expect(within(first).queryByText("flag{a}")).toBeNull();
            expect(held()).toBe(false);
            fireEvent.click(eye(first));
            await wait(29_000);
            expect(within(first).getByText("flag{a}")).toBeTruthy();
            await wait(1_500);
            expect(within(first).queryByText("flag{a}")).toBeNull();
        } finally {vi.useRealTimers();}
    });

    it("has neither answer for who may not read answers", async () => {
        manager.canManage = false;
        const calls = mockApi({Items: [attempt(1, {AnswerAvailable: false})], Total: 1});
        renderManager();
        const table = screen.getByRole("table");
        await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(2));
        expect(within(table).queryByRole("columnheader", {name: /Надіслана відповідь/})).toBeNull();
        fireEvent.click(await within(table).findByRole("button", {name: /Відкрити/}));
        expect(await screen.findAllByText("Warmup")).toBeTruthy();
        expect(screen.queryByText("Правильна відповідь")).toBeNull();
        expect(screen.queryByRole("button", {name: /відповідь/})).toBeNull();
        expect(calls.some(url => url.endsWith("answer"))).toBe(false);
    });

    it("asks the server for what the address names, and shows it as removable chips", async () => {
        window.history.replaceState(null, "", `/manage/attempts?teamId=${ids.team}&challengeId=not-an-id&correct=0&from=2026-09-29T07:00:00Z`);
        const calls = mockApi({Items: [], Total: 0});
        renderManager();
        const last = () => new URL(calls.filter(item => item.includes("/solution-attempts?")).at(-1) ?? "https://api.test");
        await waitFor(() => expect(last().searchParams.get("teamId")).toBe(ids.team));
        const url = last();
        expect(url.searchParams.get("challengeId")).toBeNull();
        expect(url.searchParams.get("correct")).toBe("false");
        // The period of a link is a whole day now: from its own midnight.
        expect(url.searchParams.get("from")).toBe(new Date("2026-09-29T00:00").toISOString());
        expect(window.location.search).not.toContain("teamId=");
        fireEvent.click(screen.getByRole("button", {name: "Прибрати фільтр «Результат»"}));
        await waitFor(() => expect(window.location.search).not.toContain("f.correct"));
        expect(window.location.search).toContain("f.team=");
    });

    const openFirst = async () => {
        const table = screen.getByRole("table");
        await within(table).findByText("Warmup");
        fireEvent.click(within(within(table).getAllByRole("row")[1]).getByRole("button", {name: /Відкрити/}));
    };

    it("asks for the reason at its field before it counts an attempt", async () => {
        const calls = mockApi({Items: [attempt(1)], Total: 1});
        renderManager();
        await openFirst();
        fireEvent.click(await screen.findByRole("button", {name: "Зарахувати"}));
        const field = screen.getByRole("textbox", {name: "Причина"});
        expect(field.getAttribute("aria-invalid")).toBe("true");
        expect(calls.some(url => url.includes("/decision"))).toBe(false);
        fireEvent.change(field, {target: {value: "typo in the key"}});
        fireEvent.click(screen.getByRole("button", {name: "Зарахувати"}));
        await waitFor(() => expect(calls.some(url => url.endsWith("/decision"))).toBe(true));
        expect(calls.some(url => url.endsWith("/question-corrections"))).toBe(false);
    });

    it("counts the answer for everyone who sent it, once the box is checked", async () => {
        const calls = mockApi({Items: [attempt(1)], Total: 1}, [], {sensitive: false}, {Fingerprint: "f1", TeamsNewlySolved: 3, TeamsInformed: 0, AttemptsJudged: 4, Teams: []});
        renderManager();
        await openFirst();
        const box = await screen.findByRole("checkbox", {name: /таку саму відповідь · 3 команди/});
        expect((box as HTMLInputElement).checked).toBe(false);
        fireEvent.click(box);
        fireEvent.change(screen.getByRole("textbox", {name: "Причина"}), {target: {value: "typo in the key"}});
        fireEvent.click(screen.getByRole("button", {name: "Зарахувати"}));
        await waitFor(() => expect(calls.some(url => url.endsWith("/question-corrections"))).toBe(true));
        expect(calls.some(url => url.endsWith("/decision"))).toBe(false);
    });

    it("offers to stop counting a counted attempt, with no box for others", async () => {
        const calls = mockApi({Items: [attempt(1, {Correct: true, AutomaticCorrect: true})], Total: 1});
        renderManager();
        await openFirst();
        expect(await screen.findByRole("button", {name: "Не зараховувати"})).toBeTruthy();
        expect(screen.queryByRole("checkbox", {name: /таку саму/})).toBeNull();
        expect(calls.some(url => url.includes("/question-corrections/preview"))).toBe(false);
    });

    // The window of «Не зараховувати», opened from the panel with the reason already written.
    const askToTakeBack = async (total: number) => {
        const calls = mockApi({Items: [attempt(1, {Correct: true, AutomaticCorrect: true})], Total: total});
        renderManager();
        await openFirst();
        fireEvent.change(await screen.findByRole("textbox", {name: "Причина"}), {target: {value: "shared answer"}});
        fireEvent.click(screen.getByRole("button", {name: "Не зараховувати"}));
        const dialog = within(await screen.findByRole("alertdialog", {hidden: true}));
        const confirm = dialog.getByRole("button", {name: /^Не зараховувати/, hidden: true}) as HTMLButtonElement;
        await waitFor(() => expect(confirm.disabled).toBe(false));
        return {calls, dialog, confirm};
    };
    const sent = (calls: string[], end: string) => calls.some(url => url.endsWith(end));

    it("takes back the only counted answer with no box in the window", async () => {
        const {calls, dialog, confirm} = await askToTakeBack(1);
        expect(dialog.queryByRole("checkbox", {hidden: true})).toBeNull();
        fireEvent.click(confirm);
        await waitFor(() => expect(sent(calls, "/decision")).toBe(true));
        expect(sent(calls, "/solution-attempts/annul")).toBe(false);
        expect(calls.find(url => url.includes("correct=true"))).toContain(`teamId=${ids.team}`);
    });

    it("takes back this answer alone unless the box for the others is checked", async () => {
        const {calls, dialog, confirm} = await askToTakeBack(2);
        expect((dialog.getByRole("checkbox", {name: "і всі інші спроби команди", hidden: true}) as HTMLInputElement).checked).toBe(false);
        fireEvent.click(confirm);
        await waitFor(() => expect(sent(calls, "/decision")).toBe(true));
        expect(sent(calls, "/solution-attempts/annul")).toBe(false);
    });

    it("takes back every counted answer of the team with the box", async () => {
        const {calls, dialog, confirm} = await askToTakeBack(2);
        fireEvent.click(dialog.getByRole("checkbox", {name: "і всі інші спроби команди", hidden: true}));
        fireEvent.click(confirm);
        await waitFor(() => expect(sent(calls, "/solution-attempts/annul")).toBe(true));
        expect(sent(calls, "/decision")).toBe(false);
    });

    it("hides the submitted value and export from viewers", async () => {
        manager.canManage = false;
        mockApi({Items: [attempt(1, {AnswerAvailable: false})], Total: 1});
        renderManager();
        const table = screen.getByRole("table");
        await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(2));
        expect(screen.getByPlaceholderText("Команда або завдання")).toBeTruthy();
        fireEvent.click(within(within(table).getAllByRole("row")[1]).getByRole("button", {name: /Відкрити/}));
        await screen.findByRole("complementary");
        expect(screen.queryByRole("button", {name: "Показати відповідь"})).toBeNull();
        expect(screen.queryByRole("button", {name: /Експорт/})).toBeNull();
    });

    it("shows the opened hints on a page of their own, with no switch", async () => {
        mockApi({Items: [], Total: 0}, [{TeamID: ids.team, TeamName: "Blue", EventChallengeID: ids.challenge, ChallengeName: "Warmup", HintID: ids.user, HintIndex: 0, UnlockedBy: ids.user, UnlockedByName: "Olena", UnlockedAt: "2026-09-29T07:30:00Z", Cost: 10}]);
        renderManager("hints");
        expect(screen.queryByRole("tab")).toBeNull();
        const table = screen.getByRole("table");
        expect(within(table).getByRole("columnheader", {name: /Вартість/})).toBeTruthy();
        expect(await within(table).findByText("Підказка 1")).toBeTruthy();
    });
});

describe("Attempts log: integrity mark", () => {
    afterEach(() => { cleanup(); manager.canManage = true; window.history.replaceState(null, "", "/"); clearPageCache(); });
    const flag = {TeamChallengeID: ids.challenge, TeamID: ids.team, ChallengeID: ids.challenge, Count: 1, Signals: ["no_work"], CrossFlagTimes: ["2026-09-29T07:31:00.000Z"]};
    const page = {Items: [attempt(1, {Correct: true, AutomaticCorrect: true, Points: 100}), attempt(2, {EventChallengeID: "0190c6a4-0000-7000-8000-000000000009", TeamChallengeID: "0190c6a4-0000-7000-8000-00000000000a", Correct: true}), attempt(3)], Total: 3};
    const flagged = () => screen.queryAllByRole("link", {name: /Є підозрілі сигнали для цього розвʼязку/});

    it("marks a flagged correct attempt only, linking to the integrity page on that team and task", async () => {
        const calls = mockApi(page, [], {sensitive: true, flags: [flag]});
        renderManager();
        const table = screen.getByRole("table");
        await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(4));
        await waitFor(() => expect(flagged()).toHaveLength(1));
        const icon = flagged()[0];
        expect(icon.getAttribute("aria-label")).toBe("Є підозрілі сигнали для цього розвʼязку: Розвʼязано без роботи із завданням");
        const href = new URL(icon.getAttribute("href")!, "https://event.test");
        expect(href.pathname).toBe("/manage/fairplay");
        expect(href.searchParams.get("teamId")).toBe(ids.team);
        expect(href.searchParams.get("challengeId")).toBe(ids.challenge);
        expect(icon.closest("tr")).toBe(within(table).getAllByRole("row")[1]);
        expect(calls.filter(url => url.endsWith("/integrity/flags"))).toHaveLength(1);
    });

    it("also marks the incorrect submission of another team's flag, with that reason only", async () => {
        const items = [attempt(1, {Correct: true, AutomaticCorrect: true}), attempt(2, {ReceivedAt: "2026-09-29T07:31:00Z"}), attempt(3)];
        mockApi({Items: items, Total: 3}, [], {sensitive: true, flags: [flag]});
        renderManager();
        const table = screen.getByRole("table");
        await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(4));
        await waitFor(() => expect(flagged()).toHaveLength(2));
        const rows = within(table).getAllByRole("row");
        expect(within(rows[2]).getByRole("link").getAttribute("aria-label")).toBe("Є підозрілі сигнали для цього розвʼязку: Надіслано прапор іншої команди");
        expect(within(rows[3]).queryByRole("link")).toBeNull();
    });

    it("asks for nothing and shows nothing without the sensitive access", async () => {
        const calls = mockApi(page, [], {sensitive: false, flags: [flag]});
        renderManager();
        await waitFor(() => expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(4));
        await waitFor(() => expect(calls.some(url => url.endsWith("/analytics/access"))).toBe(true));
        expect(calls.some(url => url.endsWith("/integrity/flags"))).toBe(false);
        expect(flagged()).toHaveLength(0);
    });

    it("stays silent when the flags call fails", async () => {
        const calls = mockApi(page, [], {sensitive: true, flagsFail: true});
        renderManager();
        await waitFor(() => expect(calls.some(url => url.endsWith("/integrity/flags"))).toBe(true));
        await waitFor(() => expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(4));
        expect(flagged()).toHaveLength(0);
        expect(screen.queryByRole("alert")).toBeNull();
    });
});
