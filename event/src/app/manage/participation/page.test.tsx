// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const server = vi.hoisted(() => ({status: "not_published", configured: false, codes: false, venue: "onsite" as string | undefined, send: true, put: vi.fn(), refuse: [] as unknown[]}));
const config = () => ({
    EventID: "3f1c2d4e-0000-4000-8000-000000000001", Participation: 1, Registration: 0, ScoreboardVisibility: 0, ParticipantsVisibility: 0, Venue: server.venue,
    PreviewDescription: "", PreviewPicture: "", MaxTeamSize: 3, MinTeamSize: null, MaxTeams: null, InfrastructureAllowed: false,
    AllowPseudonyms: false, ShowDifficulty: true, ShowTags: false, HintChargeMode: "reward", MaxFlagAttempts: null, TaskRevealMode: "all_ready",
});
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "3f1c2d4e-0000-4000-8000-000000000001", Name: "CTF 2027", Participation: 1, LogoURL: null}, canManage: true})}));
vi.mock("@/components/event/manage/managerContext", () => ({useHasKey: () => (key: string) => key === "event.comms.update" && server.send}));
vi.mock("@/components/event/EventBrandLogo", () => ({EventBrandLogo: () => null}));
vi.mock("@/api/manage", async original => ({
    ...(await original() as object),
    getManageConfig: async () => config(),
    getManageLifecycle: async () => ({Configured: server.configured, Status: server.status}),
    putManageConfig: async (_: string, input: object) => {server.put(input); const refusal = server.refuse.shift(); if (refusal) throw refusal; return {...config(), ...input};},
}));
vi.mock("@/api/entryCode", () => ({getManageSignInCode: async () => server.codes}));
vi.mock("react-hot-toast", () => ({toast: {success: vi.fn(), error: vi.fn()}}));

import ParticipationSettingsPage from "./page";
import {ManageApiError} from "@/api/manage";

const ready = "Текст із шаблону: тепер від 2 до 2 учасників.";
const drops = (teams: number) => new ManageApiError(409, 1230, undefined, {Teams: teams, Names: ["Alpha", "Beta", "Gamma"].slice(0, teams), Over: teams, Under: 0, Min: 2, Max: 2, Message: ready, Example: "Команда «Назва»: 3 учасники, потрібно від 2 до 2"});
const maximum = () => screen.findByRole("spinbutton", {name: /^Максимум/}) as Promise<HTMLInputElement>;

// jsdom has no modal dialogs.
HTMLDialogElement.prototype.showModal = function () {this.open = true;};
HTMLDialogElement.prototype.close = function () {this.open = false;};

function renderPage() {
    return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><ParticipationSettingsPage /></QueryClientProvider>);
}
const radio = (name: RegExp) => screen.findByRole("radio", {name}) as Promise<HTMLInputElement>;
const save = () => screen.getByRole("button", {name: "Зберегти"});

describe("Participation format", () => {
    afterEach(() => { cleanup(); vi.clearAllMocks(); Object.assign(server, {status: "not_published", configured: false, codes: false, venue: "onsite", send: true, refuse: []}); });

    it("asks about the teams that lose access, again when their number changed", async () => {
        Object.assign(server, {configured: true, status: "published", refuse: [drops(3), drops(4)]});
        renderPage();
        fireEvent.change(await maximum(), {target: {value: "2"}});
        fireEvent.click(save());
        expect(await screen.findByText("3 команди втратять доступ до заходу: у них більше ніж 2 учасники. Alpha, Beta, Gamma.")).toBeTruthy();
        const confirm = () => screen.getAllByRole("button", {name: "Зберегти"}).at(-1)!;
        fireEvent.click(confirm());
        await waitFor(() => expect(server.put).toHaveBeenLastCalledWith(expect.objectContaining({MaxTeamSize: 2, ConfirmedTeamsLosing: 3})));
        expect(await screen.findByText("4 команди втратять доступ до заходу: у них більше ніж 2 учасники. Alpha, Beta, Gamma, ще 1.")).toBeTruthy();
        fireEvent.click(confirm());
        await waitFor(() => expect(server.put).toHaveBeenLastCalledWith(expect.objectContaining({ConfirmedTeamsLosing: 4})));
        await waitFor(() => expect(screen.queryByText(/втратять доступ/)).toBeNull());
    });

    it("tells the captains with the ready text, which the organiser may change or switch off", async () => {
        Object.assign(server, {configured: true, status: "published", refuse: [drops(3)]});
        renderPage();
        fireEvent.change(await maximum(), {target: {value: "2"}});
        fireEvent.click(save());
        const text = await screen.findByRole("textbox", {name: "Повідомлення капітанам"}) as HTMLTextAreaElement;
        expect(text.value).toBe(ready);
        expect(screen.getByText("Під текстом: «Команда «Назва»: 3 учасники, потрібно від 2 до 2» і кнопка «Відкрити команду».")).toBeTruthy();
        const confirm = () => screen.getAllByRole("button", {name: "Зберегти"}).at(-1)!;
        fireEvent.change(text, {target: {value: "  "}});
        fireEvent.click(confirm());
        expect(screen.getByText("Напишіть повідомлення або зніміть позначку.")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Повернути стандартний текст"}));
        expect(text.value).toBe(ready);
        fireEvent.change(text, {target: {value: "Своє слово"}});
        fireEvent.click(confirm());
        await waitFor(() => expect(server.put).toHaveBeenLastCalledWith(expect.objectContaining({ConfirmedTeamsLosing: 3, CaptainsMessage: "Своє слово"})));
    });

    it("says why the captains cannot be told without the right to send", async () => {
        Object.assign(server, {configured: true, status: "published", send: false, refuse: [drops(3)]});
        renderPage();
        fireEvent.change(await maximum(), {target: {value: "2"}});
        fireEvent.click(save());
        expect(await screen.findByText("Повідомити капітанів не можна: для цього потрібне право надсилати сповіщення заходу.")).toBeTruthy();
        expect(screen.queryByRole("checkbox", {name: "Повідомити капітанів"})).toBeNull();
    });

    it("sends nothing when the box is cleared", async () => {
        Object.assign(server, {configured: true, status: "published", refuse: [drops(1)]});
        renderPage();
        fireEvent.change(await maximum(), {target: {value: "2"}});
        fireEvent.click(save());
        fireEvent.click(await screen.findByRole("checkbox", {name: "Повідомити капітанів"}));
        fireEvent.click(screen.getAllByRole("button", {name: "Зберегти"}).at(-1)!);
        await waitFor(() => expect(server.put).toHaveBeenLastCalledWith(expect.objectContaining({ConfirmedTeamsLosing: 1})));
        expect(server.put.mock.calls.at(-1)![0]).not.toHaveProperty("CaptainsMessage");
    });

    it("shows at the maximum that the reservation cannot hold such teams", async () => {
        Object.assign(server, {configured: true, status: "published", refuse: [new ManageApiError(409, 2508)]});
        renderPage();
        fireEvent.change(await maximum(), {target: {value: "40"}});
        fireEvent.click(save());
        expect(await screen.findByText("Зарезервованих ресурсів не вистачає на такі великі команди.")).toBeTruthy();
        expect((await maximum()).getAttribute("aria-describedby")).toBe("max-team-size-error");
    });

    it("says which maximum still fits and leads to booking when the reservation is short", async () => {
        Object.assign(server, {configured: true, status: "published", refuse: [new ManageApiError(409, 2508, undefined, {FitsMax: 7, Book: true})]});
        renderPage();
        fireEvent.change(await maximum(), {target: {value: "20"}});
        fireEvent.click(save());
        expect(await screen.findByText(/вистачає на команди до 7 учасників/)).toBeTruthy();
        expect(screen.getByRole("link", {name: "«Ресурси»"}).getAttribute("href")).toBe("/manage/resources?request=1");
        fireEvent.change(await maximum(), {target: {value: "7"}});
        expect(screen.queryByText(/вистачає на команди/)).toBeNull();
    });

    it("lets the place change after publication, not the format", async () => {
        Object.assign(server, {configured: true, status: "published"});
        renderPage();
        expect((await radio(/^Команди/)).disabled).toBe(true);
        fireEvent.click(await radio(/^Змішано/));
        fireEvent.click(save());
        await waitFor(() => expect(server.put).toHaveBeenCalledWith(expect.objectContaining({Venue: "hybrid", Participation: 1})));
    });

    it("keeps fields and links beside the radios, not inside their labels", async () => {
        renderPage();
        const team = await radio(/^Команди/);
        const field = screen.getByRole("spinbutton", {name: /^Максимум/});
        expect(team.closest("label")!.contains(field)).toBe(false);
        expect(screen.getByRole("link", {name: "«Реєстрації»"}).closest("label")).toBeNull();
        fireEvent.click(await radio(/^Особисто/));
        expect(screen.queryByRole("spinbutton", {name: /^Максимум/})).toBeNull();
    });

    it("asks before going online ends the sign-in by code", async () => {
        server.codes = true;
        renderPage();
        fireEvent.click(await radio(/^Онлайн/));
        fireEvent.click(save());
        expect(await screen.findByText("Зробити захід онлайн?")).toBeTruthy();
        expect(server.put).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", {name: "Зробити онлайн"}));
        await waitFor(() => expect(server.put).toHaveBeenCalledWith(expect.objectContaining({Venue: "online"})));
    });

    it("has no place to choose against a server that does not know it", async () => {
        server.venue = undefined;
        renderPage();
        await radio(/^Команди/);
        expect(screen.queryByRole("radio", {name: /^Онлайн/})).toBeNull();
    });
});
