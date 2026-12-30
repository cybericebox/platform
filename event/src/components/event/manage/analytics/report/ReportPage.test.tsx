// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const event = vi.hoisted(() => ({EventID: "01a0d498-32b3-7a38-8355-30cc209f56ab", Participation: 1, LogoURL: null}));
import {ManagerContext} from "@/components/event/manage/managerContext";
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event, canManage: true})}));
vi.mock("@/utils/origins", async original => ({...(await original() as object), apiOrigin: "https://api.test", requireApiOrigin: () => "https://api.test"}));
vi.mock("@/components/event/manage/PageLine", () => ({PageAction: ({children}: {children: React.ReactNode}) => <div>{children}</div>, PageName: () => null}));

import {ReportPage} from "./ReportPage";

afterEach(cleanup);

const at = (hour: number) => `2026-12-27T${String(hour).padStart(2, "0")}:00:00Z`;
const task = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ChallengeID: id, Name: name, ModuleID: "m1", ModuleName: "Web", Difficulty: "easy", Points: 100, Solved: 2, Tried: 3, MedianSeconds: 600, FirstTeam: "Blue", FirstAt: at(11), ...extra});
const report = (extra: Record<string, unknown> = {}) => ({
    Final: true, RefreshedAt: null, StartAt: at(10), FinishAt: at(18),
    Totals: {Teams: 2, Registered: 8, InTeams: 8, Entered: 7, Scored: 6, Tasks: 2, SolvedTasks: 1, Solves: 2, Answers: 8, Wrong: 6, FirstSolveAt: at(11)},
    BucketMinutes: 60, Buckets: [{At: at(10), Solves: 0}, {At: at(11), Solves: 2}], LeaderChanges: 1,
    Moments: [{At: at(11), Kind: "first_solve", TeamName: "Blue", TaskName: "Cookie", Points: 100}],
    Tasks: [task("c1", "Cookie"), task("c2", "Oracle", {Solved: 0, Tried: 1, MedianSeconds: null, FirstTeam: "", FirstAt: null, Difficulty: "expert", Points: 800})],
    Teams: [{TeamID: "t1", Name: "Blue", Rank: 1, Points: 100, Solved: 1, Members: 4}, {TeamID: "t2", Name: "Red", Rank: 2, Points: 0, Solved: 0, Members: 4}],
    Cells: [{TeamID: "t1", ChallengeID: "c1", Solved: true}, {TeamID: "t2", ChallengeID: "c2", Solved: false}],
    PeopleHidden: false, TopParticipants: [{Name: "Olena", TeamName: "Blue", Points: 100, Solves: 1}], Hints: {Opened: 0, SolvedAfter: 0, ByTask: []}, Stands: null, ...extra,
});

function show(data: unknown, canExport = true) {
    const calls: {url: string; body?: string}[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({url: String(input), body: init?.body as string | undefined});
        if (String(input).endsWith("/report/files")) return new Response("%PDF", {status: 200});
        return new Response(JSON.stringify({Status: {Code: 0}, Data: data}), {status: 200});
    }) as typeof fetch;
    render(<ManagerContext.Provider value={{event: event as never, canManage: true, canExport}}><QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><ReportPage /></QueryClientProvider></ManagerContext.Provider>);
    return calls;
}

const openMenu = async () => fireEvent.keyDown(await screen.findByRole("button", {name: "Інші дії"}), {key: "Enter"});

describe("Report", () => {
    it("tells the story in conclusions and leaves out blocks with no data", async () => {
        show(report());
        expect(await screen.findByRole("region", {name: "Перемогла команда «Blue»: лідер змінювався 1 раз"})).toBeTruthy();
        expect(screen.getByRole("region", {name: "1 завдання не піддалося нікому"})).toBeTruthy();
        expect(screen.getByRole("region", {name: "Найбільше приніс Olena"})).toBeTruthy();
        expect(screen.getByRole("img", {name: "Oracle: пробували"})).toBeTruthy();
        expect(screen.queryByText("Стенди")).toBeNull();
        expect(screen.queryByText("Де брали підказки")).toBeNull();
    });

    it("names no person when the server hides them", async () => {
        show(report({PeopleHidden: true, TopParticipants: []}));
        await screen.findByRole("region", {name: "Шлях учасника"}).catch(() => undefined);
        await screen.findByText("Найважчі");
        expect(screen.queryByText("Olena")).toBeNull();
    });

    it("asks only for a password and sends it in the body", async () => {
        URL.createObjectURL = vi.fn(() => "blob:x");
        URL.revokeObjectURL = vi.fn();
        const calls = show(report());
        await screen.findByText("Найважчі");
        await openMenu();
        fireEvent.click(await screen.findByRole("menuitem", {name: "Експорт ZIP: архів"}));
        fireEvent.change(await screen.findByLabelText("Пароль на файл"), {target: {value: "s3cret"}});
        expect(screen.queryByRole("checkbox")).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Експорт ZIP"}));
        await waitFor(() => expect(calls.some(call => call.url.endsWith("/manage/analytics/report/files") && call.body === JSON.stringify({Kind: "archive", Password: "s3cret"}))).toBe(true));
    });

    it("says a refused password beside the field, until it is changed", async () => {
        show(report());
        await screen.findByText("Найважчі");
        const answer = globalThis.fetch;
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => String(input).endsWith("/report/files")
            ? new Response(JSON.stringify({Status: {Code: 22210}}), {status: 400}) : answer(input, init)) as typeof fetch;
        await openMenu();
        fireEvent.click(await screen.findByRole("menuitem", {name: "Експорт ZIP: архів"}));
        const field = await screen.findByLabelText("Пароль на файл");
        fireEvent.change(field, {target: {value: "   "}});
        fireEvent.click(screen.getByRole("button", {name: "Експорт ZIP"}));
        expect((await screen.findByRole("alert")).textContent).toMatch(/пробілів/);
        expect(field.getAttribute("aria-invalid")).toBe("true");
        fireEvent.change(field, {target: {value: "s3cret"}});
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("names no hottest hour and no strongest module on a tie", async () => {
        show(report({Buckets: [{At: at(11), Solves: 2}, {At: at(12), Solves: 2}], Tasks: [task("c1", "Cookie"), task("c2", "Oracle", {ModuleID: "m2", ModuleName: "Crypto"})]}));
        expect(await screen.findByRole("region", {name: "Розвʼязання за годинами"})).toBeTruthy();
        expect(screen.getByRole("region", {name: "Напрями"})).toBeTruthy();
        expect(screen.queryByText(/Найгарячіше|Найсильніший/)).toBeNull();
    });

    it("keeps the files closed while the event runs", async () => {
        show(report({Final: false, FinishAt: null}));
        await screen.findByText("Найважчі");
        await openMenu();
        expect((await screen.findByRole("menuitem", {name: "Експорт PDF: звіт заходу"})).getAttribute("aria-disabled")).toBe("true");
    });

    it("says there is nothing yet before the first answer", async () => {
        const data = report();
        show({...data, Totals: {...data.Totals, Answers: 0}});
        expect(await screen.findByText("Ще немає відповідей. Звіт зʼявиться з першими з них.")).toBeTruthy();
    });
});
