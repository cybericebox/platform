// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {createManageTeams, sendInvitations} from "@/api/manageInvites";
import {changeManageTeamMember} from "@/api/manageTeams";
import {AddPeopleDialog} from "./AddPeopleDialog";
import {NewTeamDialog} from "./NewTeamDialog";

vi.mock("@/components/event/EventBrandLogo", () => ({EventBrandLogo: () => null}));
let teamFields: unknown = null;
vi.mock("@/api/manageTeamFields", () => ({getManageTeamFields: async () => teamFields}));
vi.mock("@/api/manageParticipantForm", () => ({getManageParticipantForm: async () => null}));
vi.mock("@/api/managePeople", () => ({loadTeams: async () => [{ID: "t1", Name: "Blue", MemberCount: 4}]}));
vi.mock("@/api/manage", async original => ({...await original() as object, getManageConfig: async () => ({MaxTeamSize: 3, MinTeamSize: 2})}));
vi.mock("@/api/manageInvites", () => ({sendInvitations: vi.fn(), createManageTeams: vi.fn()}));
vi.mock("@/api/manageParticipants", () => ({getManageParticipants: async () => ({Items: [{UserID: "m1", Name: "Ira Free", Email: "ira@x.test"}, {UserID: "m2", Name: "Taken", Email: "t@x.test", TeamID: "t9"}], NextCursor: null})}));
vi.mock("@/api/manageTeams", async original => ({...await original() as object, changeManageTeamMember: vi.fn(async () => {})}));
const files = vi.hoisted(() => ({manage: vi.fn(), self: vi.fn()}));
vi.mock("@/api/answerFiles", async original => ({...await original() as object, uploadManageAnswerFile: files.manage, uploadSelfAnswerFile: files.self}));
vi.mock("../managerContext", () => ({useHasKey: () => () => true}));

const sent = vi.mocked(sendInvitations), teams = vi.mocked(createManageTeams);
const team = {Teams: [], Assigned: 0, Invited: 1, Unchanged: 0, NotSent: [], Issues: []};

beforeEach(() => {
    sent.mockImplementation(async (_event, entries, _team, _send, _now, dryRun) => entries.map(entry => ({Email: entry.Email ?? "", UserID: dryRun ? null : "u", Code: entry.Email === "taken@x.test" ? "already_participant" as const : null, ...(!dryRun && entry.Email === "new@x.test" ? {Pending: true} : {}), ...(entry.Email === "back@x.test" ? {Returning: true} : {})})));
    teams.mockResolvedValue(team);
});
afterEach(() => {cleanup(); vi.clearAllMocks(); sessionStorage.clear(); teamFields = null;});

const added = vi.fn(async () => {});
function open(window: "people" | "team" = "people") {
    const props = {eventID: "e1", onClose: () => {}, onAdded: added};
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
        {window === "team" ? <NewTeamDialog {...props} /> : <AddPeopleDialog {...props} teamMode />}
    </QueryClientProvider>);
}
const field = () => screen.getByRole("textbox", {name: /^(Люди|Учасники команди)/});
const type = (text: string) => {fireEvent.change(field(), {target: {value: text}}); fireEvent.keyDown(field(), {key: "Enter"});};
const submit = () => fireEvent.submit(field().closest("form")!);
const button = (name: RegExp) => screen.getByRole("button", {name}) as HTMLButtonElement;

describe("adding participants", () => {
    it("says at the person what stands in the way, counts only the good ones and tells who still has to answer", async () => {
        open();
        expect(button(/^Додати учасників$/).disabled).toBe(true);
        type("new@x.test"); type("taken@x.test"); type("old@x.test");
        expect(await screen.findByText("Уже бере участь або подав заявку")).toBeTruthy();
        expect(sent.mock.calls.every(call => call[5] === true)).toBe(true);
        expect(button(/^Додати 2 учасників$/).disabled).toBe(false);
        submit();
        expect(await screen.findByText("Ще мають відповісти · 1")).toBeTruthy();
        expect(screen.getByText("Уже в заході · 1")).toBeTruthy();
        expect(screen.getByText("Не додано · 1")).toBeTruthy();
        const real = sent.mock.calls.at(-1)!;
        expect(real[1].map(entry => entry.Email)).toEqual(["new@x.test", "old@x.test"]);
        expect(real[3]).toBe(true);
        expect(real[5]).toBeUndefined();
        await waitFor(() => expect(added).toHaveBeenCalled());
    });

    it("says quietly that a person was removed earlier, and adds them", async () => {
        open();
        type("back@x.test");
        expect(await screen.findByText("Раніше прибрали · Отримає лист", {}, {timeout: 3000})).toBeTruthy();
        expect(button(/^Додати 1 учасника$/).disabled).toBe(false);
    });

    it("adds without letters when the box is cleared", async () => {
        open();
        expect(screen.queryByRole("checkbox", {name: "Надсилати листи учасникам"})).toBeNull();
        type("old@x.test");
        fireEvent.click(screen.getByRole("checkbox", {name: "Надсилати листи учасникам"}));
        submit();
        await screen.findByText("Уже в заході · 1");
        expect(sent.mock.calls.at(-1)![3]).toBe(false);
    });

    it("takes a CSV file dropped anywhere into the same list", async () => {
        open();
        const csv = new File(["email,first_name\na@x.test,Ann\nb@x.test,\n"], "people.csv", {type: "text/csv"});
        fireEvent.drop(screen.getByRole("dialog"), {dataTransfer: {types: ["Files"], files: [csv], dropEffect: ""}});
        expect(await screen.findByText("Ann")).toBeTruthy();
        expect(screen.getByText("b@x.test")).toBeTruthy();
    });
});

describe("adding to a team", () => {
    it("puts a participant without a team in it, and invites the rest, from one field", async () => {
        render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
            <AddPeopleDialog eventID="e1" teamMode team={{ID: "t1", Name: "Blue", Seats: 1}} onClose={() => {}} onAdded={added} />
        </QueryClientProvider>);
        type("ira@x.test");
        expect(await screen.findByText(/Вже учасник/)).toBeTruthy();
        type("old@x.test");
        expect(screen.getByText("Отримає лист")).toBeTruthy();
        submit();
        await screen.findByText("Уже в заході · 2");
        expect(vi.mocked(changeManageTeamMember)).toHaveBeenCalledWith("e1", "t1", "m1", "add");
        expect(sent.mock.calls.at(-1)![1].map(entry => entry.Email)).toEqual(["old@x.test"]);
    });
});

describe("who already takes part", () => {
    it("is marked in the search and cannot be ticked, unless they can join the team", async () => {
        open();
        fireEvent.focus(field());
        fireEvent.change(field(), {target: {value: "x.test"}});
        for (const name of [/Ira Free/, /Taken/]) expect((await screen.findByRole("checkbox", {name})).hasAttribute("disabled")).toBe(true);
        cleanup();
        sessionStorage.clear();
        open("team");
        fireEvent.change(field(), {target: {value: "x.test"}});
        expect((await screen.findByRole("checkbox", {name: /Ira Free/})).hasAttribute("disabled")).toBe(false);
        expect(screen.getByRole("checkbox", {name: /Taken/}).hasAttribute("disabled")).toBe(true);
    });
});

describe("creating a team", () => {
    it("shows the size while filling in, lets another be captain and sends the good ones", async () => {
        open("team");
        fireEvent.change(screen.getByRole("textbox", {name: /^Назва/}), {target: {value: "Alpha"}});
        type("a@x.test");
        expect(await screen.findByText("1 з 3 · мінімум 2")).toBeTruthy();
        // Nothing is red before the person tries to go on.
        expect(screen.getByText("1 з 3 · мінімум 2").className).not.toContain("is-error");
        submit();
        expect(screen.getByText("У команді замало людей")).toBeTruthy();
        expect(screen.getByText("1 з 3 · мінімум 2").className).toContain("is-error");
        expect(teams.mock.calls.every(call => call[2] === true)).toBe(true);
        type("b@x.test"); type("c@x.test"); type("d@x.test");
        expect(screen.getByText("Понад максимум: у команді не більше 3")).toBeTruthy();
        expect(screen.getByText("3 з 3 · мінімум 2")).toBeTruthy();
        fireEvent.click(button(/^Зробити капітаном: b@x.test$/));
        await waitFor(() => expect(button(/Створити команду · 3 людини/).disabled).toBe(false));
        submit();
        expect(await screen.findByText("Команду «Alpha» створено")).toBeTruthy();
        const [, batch, dryRun] = teams.mock.calls.at(-1)!;
        expect(dryRun).toBe(false);
        expect(batch[0].CaptainEmail).toBe("b@x.test");
        expect(batch[0].Members.map(member => member.Email)).toEqual(["a@x.test", "b@x.test", "c@x.test"]);
    });

    it("puts the server's words about the name at the name", async () => {
        teams.mockResolvedValue({...team, Issues: [{Team: 0, Email: "", Code: "team_exists"}]});
        open("team");
        const name = screen.getByRole("textbox", {name: /^Назва/});
        fireEvent.change(name, {target: {value: "Alpha"}});
        type("a@x.test"); type("b@x.test");
        await waitFor(() => expect(name.getAttribute("aria-invalid")).toBe("true"));
        expect(name.closest(".ib-field")!.contains(document.getElementById(name.getAttribute("aria-describedby")!))).toBe(true);
        submit();
        expect(teams.mock.calls.every(call => call[2] === true)).toBe(true);
    });

    it("asks for the extra fields in a step of their own, checked on «Далі», and keeps what was typed", async () => {
        teamFields = {Enabled: true, Required: true, Document: {blocks: [{id: "c", type: "field", key: "city", input: "text", label: "Місто", required: true}, {id: "s", type: "field", key: "seat", input: "text", label: "Місце", staffOnly: true}]}};
        open("team");
        const next = await screen.findByRole("button", {name: "Далі"});
        expect(screen.queryByRole("textbox", {name: "Місце"})).toBeNull();
        fireEvent.change(screen.getByRole("textbox", {name: /^Назва/}), {target: {value: "Alpha"}});
        fireEvent.click(next);
        expect(await screen.findByText("Обовʼязкове поле")).toBeTruthy();
        fireEvent.change(screen.getByRole("textbox", {name: /^Місто/}), {target: {value: "Київ"}});
        fireEvent.click(next);
        type("a@x.test"); type("b@x.test");
        fireEvent.click(screen.getByRole("button", {name: "Назад"}));
        expect((screen.getByRole("textbox", {name: /^Назва/}) as HTMLInputElement).value).toBe("Alpha");
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        submit();
        expect(await screen.findByText("Команду «Alpha» створено")).toBeTruthy();
        expect(teams.mock.calls.at(-1)![1][0].Fields).toEqual({city: "Київ"});
    });

    it("sends a file of the new team as an organiser", async () => {
        const stored = {id: "00000000-0000-4000-8000-000000000900", name: "rules.pdf", size: 4, contentType: "application/pdf"};
        files.manage.mockResolvedValue(stored);
        teamFields = {Enabled: true, Required: true, Document: {blocks: [{id: "d", type: "field", key: "doc", input: "file", label: "Документ", required: true, fileTypes: ["pdf"], maxSizeMB: 1}]}};
        open("team");
        const next = await screen.findByRole("button", {name: "Далі"});
        fireEvent.change(screen.getByRole("textbox", {name: /^Назва/}), {target: {value: "Alpha"}});
        const file = new File(["%PDF"], "rules.pdf", {type: "application/pdf"});
        fireEvent.change(document.querySelector<HTMLInputElement>("input[type=file]")!, {target: {files: [file]}});
        await waitFor(() => expect(files.manage).toHaveBeenCalledWith("e1", "team", "doc", file));
        expect(files.self).not.toHaveBeenCalled();
        await screen.findByText("rules.pdf");
        fireEvent.click(next);
        type("a@x.test"); type("b@x.test");
        submit();
        expect(await screen.findByText("Команду «Alpha» створено")).toBeTruthy();
        expect(teams.mock.calls.at(-1)![1][0].Fields).toEqual({doc: stored});
    });
});
