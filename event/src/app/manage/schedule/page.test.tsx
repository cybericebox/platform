// @vitest-environment jsdom
/* eslint-disable @next/next/no-html-link-for-pages -- Exercises the real manual-draft navigation guard. */
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {act, cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import type {ManageConfig, ManageLifecycle} from "@/api/manage";
import type {ScheduleInput} from "@/api/manageStages";
import {ManualDraftProvider} from "@/components/event/manage/manualDraft";
import {ManageApiError} from "@/api/manage";
import {t} from "@/i18n/t";
import ManageSchedulePage from "./page";

const server = vi.hoisted(() => ({lifecycle: null as unknown as ManageLifecycle, parts: [] as Record<string, unknown>[], version: "v1", remove: vi.fn(), update: vi.fn(), save: vi.fn(), saveConfig: vi.fn(), canManage: true, scoringMode: 0}));
vi.mock("next/navigation", () => ({usePathname: () => "/manage/schedule", useRouter: () => ({push: vi.fn(), replace: vi.fn()})}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "event-a", Name: "Event", LogoURL: ""}, canManage: server.canManage})}));
vi.mock("@/components/event/manage/managerContext", async original => ({...(await original() as object), useHasKey: () => () => true}));
vi.mock("@/api/manageTeams", () => ({getManageTeams: async () => ({Items: [], Total: 0})}));
vi.mock("@/api/manage", async original => ({...(await original() as object), getManageConfig: async () => config, getManageLifecycle: async () => server.lifecycle, getManageScoring: async () => ({Mode: server.scoringMode}), putManageConfig: (...args: unknown[]) => server.saveConfig(...args)}));
vi.mock("@/api/manageStages", async original => ({...(await original() as object),
    getManageSchedule: async () => ({Version: server.version, Lifecycle: server.lifecycle, Parts: server.parts}),
    putManageSchedule: async (eventID: string, input: ScheduleInput) => server.save(eventID, input),
    getStageTeams: async () => ({Mode: 0, Count: 0, Teams: []}),
    deleteManageStage: async (eventID: string, stageID: string) => server.remove(eventID, stageID),
    updateManageStage: async (eventID: string, stageID: string, input: unknown) => server.update(eventID, stageID, input),
}));
const part = (n: number, extra: Record<string, unknown> = {}) => ({
    ID: `part-${n}`, Name: "", OpensAt: `2026-10-1${n + 1}T10:00:00.000Z`, ClosesAt: `2026-10-1${n + 1}T18:00:00.000Z`, StartMode: 0, StartedAt: null, CountdownSeconds: 10, KeepReadable: true,
    RatingWeight: 1, LabRetentionMinutes: null, State: "upcoming", First: false, Last: false, DeployLeadMinutes: 0, ...extra,
});
vi.mock("react-hot-toast", () => ({toast: {success: vi.fn(), error: vi.fn()}}));

const lifecycle: ManageLifecycle = {
    Configured: true, JoinPolicy: 0, PublishAt: "2026-10-12T08:00:00.000Z", StartAt: "2026-10-12T10:00:00.000Z",
    FinishAt: "2026-10-26T18:00:00.000Z", WithdrawAt: "2026-11-01T09:00:37.000Z", Status: "not_published", PublishHeld: false, PublishMissing: [], UpdatedAt: "2026-10-11T08:00:00.000Z",
    Infrastructure: {HasDynamicLabs: false, LaboratoriesAvailable: true, RequiresVPN: false, CanStart: true, Reason: null},
};
const config: ManageConfig = {
    EventID: "event-a", Participation: 0, Registration: 0, ScoreboardVisibility: 0, ParticipantsVisibility: 0,
    PreviewDescription: "", PreviewPicture: "", MaxTeamSize: 3, MinTeamSize: null, MaxTeams: null, InfrastructureAllowed: false,
    AllowPseudonyms: false, ShowDifficulty: true, ShowTags: false, HintChargeMode: "reward", MaxFlagAttempts: null, TaskRevealMode: "all_ready",
    ShowStartCountdown: true, ShowFinishCountdown: true, FinishCountdownMinutes: 30, FinishCountdownMode: "before_end", LabPolicy: null,
    Theme: {Brand: "#211A52", Accent: "", AccentLight: "#211A52", AccentDark: "#E6E6EE", AccentLive: "#FFFFFF", Version: 1}, UpdatedAt: "2026-10-11T08:00:00.000Z",
};
HTMLDialogElement.prototype.showModal ??= function () {this.setAttribute("open", "");};
HTMLDialogElement.prototype.close ??= function () {this.removeAttribute("open");};

beforeEach(() => {
    sessionStorage.clear(); window.history.replaceState({}, "", "/manage/schedule"); server.canManage = true; server.lifecycle = {...lifecycle}; server.scoringMode = 0;
    server.saveConfig.mockReset().mockImplementation(async (_id: string, input: Record<string, unknown>) => ({...config, ...input}));
    server.parts = [part(1, {ClosesAt: "2026-10-26T18:00:00.000Z", OpensAt: "2026-10-12T10:00:00.000Z"})]; server.version = "v1";
    server.save.mockReset().mockImplementation(async (_eventID: string, input: ScheduleInput) => {
        server.parts = input.Parts.map((item, index) => part(index + 1, {...item, ID: item.ID ?? `part-new-${index}`}));
        server.lifecycle = {...server.lifecycle, PublishAt: input.PublishAt, WithdrawAt: input.WithdrawAt, Configured: true};
        server.version = "v2";
        return {Version: "v2", Lifecycle: server.lifecycle, Parts: server.parts};
    });
    server.remove.mockReset().mockImplementation(async (_eventID: string, stageID: string) => {server.parts = server.parts.filter(item => item.ID !== stageID); server.version = "v3";});
    server.update.mockReset();
});
afterEach(cleanup);

function page() {
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    return render(<QueryClientProvider client={client}><ManualDraftProvider userID="user-a" eventID="event-a"><div className="event-manage-shell"><ManageSchedulePage /><a href="/manage/settings" onClick={event => event.preventDefault()}>next</a></div></ManualDraftProvider></QueryClientProvider>);
}
const button = (name: string) => screen.getByRole("button", {name});
const save = () => button(t("common.save"));
const block = (n: number) => screen.getByRole("region", {name: t("manage.stages.partN", {n})});
const ready = () => screen.findByRole("region", {name: t("manage.stages.partN", {n: 1})});
const rename = (n: number, value: string) => fireEvent.change(within(block(n)).getByRole("textbox", {name: t("manage.stages.name")}), {target: {value}});
const sent = () => server.save.mock.calls.at(-1)![1] as ScheduleInput;
const choose = (scope: ReturnType<typeof within> | typeof screen, name: string, option: string) => {
    fireEvent.pointerDown(scope.getByRole("button", {name}), {button: 0, ctrlKey: false});
    fireEvent.click(screen.getByRole("menuitemradio", {name: option}));
};
const drafts = () => Object.keys(sessionStorage).filter(key => key.startsWith("cib_manual_draft_"));

describe("event time", () => {
    it("has one Save, off until something changes", async () => {
        page(); await ready();
        expect(screen.getAllByRole("button", {name: t("common.save")})).toHaveLength(1);
        expect(save()).toHaveProperty("disabled", true);
        rename(1, "Відбір");
        expect(save()).toHaveProperty("disabled", false);
        rename(1, "");
        expect(save()).toHaveProperty("disabled", true);
    });

    it("saves the whole time at once and keeps the saved seconds of untouched dates", async () => {
        server.lifecycle = {...lifecycle, Status: "published", PublishAt: "2026-10-12T08:00:37.123Z"};
        page(); await ready();
        expect(screen.queryByRole("button", {name: t("manage.schedule.from")})).toBeNull();
        rename(1, "Відбір"); fireEvent.click(save());
        await waitFor(() => expect(server.save).toHaveBeenCalled());
        expect(sent()).toMatchObject({Version: "v1", PublishAt: "2026-10-12T08:00:37.123Z", WithdrawAt: "2026-11-01T09:00:37.000Z",
            Parts: [{ID: "part-1", Name: "Відбір", OpensAt: "2026-10-12T10:00:00.000Z", ClosesAt: "2026-10-26T18:00:00.000Z", StartMode: 0, KeepReadable: true}]});
        await waitFor(() => expect(save()).toHaveProperty("disabled", true));
        expect(drafts()).toHaveLength(0);
    });

    it("closes at the chosen time, never when the date is empty", async () => {
        page(); await ready();
        fireEvent.click(button(t("manage.schedule.withdraw.clear")));
        expect(button(t("manage.schedule.until")).textContent).toContain(t("manage.schedule.withdraw.never"));
        expect(screen.queryByRole("button", {name: t("manage.schedule.withdraw.clear")})).toBeNull();
        fireEvent.click(save());
        await waitFor(() => expect(sent().WithdrawAt).toBeNull());
    });

    it("refuses a closing before the end beside its field and sends nothing", async () => {
        server.lifecycle = {...lifecycle, WithdrawAt: "2026-10-26T17:00:00.000Z"};
        const {container} = page(); await ready();
        expect(screen.getByRole("alert").textContent).toMatch(/^Не раніше /);
        rename(1, "Відбір");
        expect(save()).toHaveProperty("disabled", true);
        fireEvent.submit(container.querySelector("form")!);
        expect(server.save).not.toHaveBeenCalled();
    });

    it("starts a new part where the one before ends and asks its end", async () => {
        page(); await ready();
        fireEvent.click(button(t("manage.stages.add")));
        await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe(t("manage.stages.closes")));
        expect(within(block(2)).getByRole("button", {name: t("manage.stages.opens")}).textContent).toContain(
            within(block(1)).getByRole("button", {name: t("manage.stages.closes")}).querySelector(".event-date-picker__short")!.textContent!);
        expect(within(block(2)).queryByText(t("manage.schedule.validation.startRequired"))).toBeNull();
    });

    it("keeps «Команди» of an unsaved part in its menu, greyed out, with what to do first", async () => {
        page(); await ready();
        fireEvent.click(button(t("manage.stages.add")));
        fireEvent.pointerDown(button(t("manage.stages.actionsAria", {n: 2})), {button: 0, ctrlKey: false});
        const item = screen.getByRole("menuitem", {name: t("manage.stages.teams.label")});
        expect(item.getAttribute("aria-disabled")).toBe("true");
        expect(item.hasAttribute("data-disabled")).toBe(false);
        expect(screen.getByText(t("manage.stages.teams.saveFirst"))).toBeTruthy();
        fireEvent.click(item);
        expect(screen.getByRole("menuitem", {name: t("manage.stages.teams.label")})).toBeTruthy();
    });

    it("adds no part after one without an end", async () => {
        server.parts = [part(1, {ClosesAt: ""})];
        page(); await ready();
        expect(button(t("manage.stages.add"))).toHaveProperty("disabled", true);
        expect(screen.getByText(t("manage.stages.addNeedsEnd"))).toBeTruthy();
    });

    it("shows start, countdown and reading of a part under its dates and saves them", async () => {
        page(); await ready();
        expect(screen.queryByLabelText(t("manage.stages.countdown"))).toBeNull();
        choose(within(block(1)), t("manage.stages.start"), t("manage.stages.start.button"));
        // The countdown stands beside the way of starting, on the same line of the part.
        const beside = screen.getByLabelText(t("manage.stages.countdown")).closest(".event-time-part__run")!;
        expect(within(beside as HTMLElement).getByRole("button", {name: t("manage.stages.start")})).toBeTruthy();
        fireEvent.change(screen.getByLabelText(t("manage.stages.countdown")), {target: {value: "500"}});
        expect(save()).toHaveProperty("disabled", true);
        fireEvent.change(screen.getByLabelText(t("manage.stages.countdown")), {target: {value: "30"}});
        choose(within(block(1)), t("manage.stages.after"), t("manage.stages.after.hidden"));
        fireEvent.click(save());
        await waitFor(() => expect(sent().Parts[0]).toMatchObject({StartMode: 1, CountdownSeconds: 30, KeepReadable: false}));
    });

    // jsdom lays nothing out, so the rule itself is read: a part is one line, and only a phone stacks its fields.
    it("keeps a part on one line above a phone: the table scrolls in its own frame", () => {
        const css = readFileSync(join(__dirname, "../../../components/event/manage/schedule/schedule.css"), "utf8");
        expect(css).toMatch(/\.event-time__parts\{[^}]*overflow-x:auto/);
        expect(css).toMatch(/\.event-time-part\{[^}]*min-width:1112px/);
        const stacked = css.slice(css.indexOf("@container event-time (max-width:620px)"));
        expect(stacked).toContain(".event-time__columns{display:none}");
        expect(css.slice(0, css.indexOf("@container"))).not.toContain(".event-time__columns{display:none}");
    });

    it("locks the start of a part that runs", async () => {
        server.parts = [part(1, {State: "open"})];
        page(); await ready();
        expect(within(block(1)).queryByRole("button", {name: t("manage.stages.opens")})).toBeNull();
        expect(within(block(1)).getByRole("button", {name: t("manage.stages.closes")})).toHaveProperty("disabled", false);
    });

    it("takes a deleted part out of the form until Save, and brings it back on request", async () => {
        server.parts = [part(1), part(2)];
        page(); await ready();
        const remove = () => {
            fireEvent.pointerDown(button(t("manage.stages.actionsAria", {n: 2})), {button: 0, ctrlKey: false});
            fireEvent.click(screen.getByRole("menuitem", {name: t("manage.stages.delete")}));
        };
        remove();
        expect(screen.queryByRole("region", {name: t("manage.stages.partN", {n: 2})})).toBeNull();
        fireEvent.click(button(t("manage.stages.restore")));
        expect(block(2)).toBeTruthy();
        expect(save()).toHaveProperty("disabled", true);
        remove(); fireEvent.click(save());
        await waitFor(() => expect(sent().Parts.map(item => item.ID)).toEqual(["part-1"]));
    });

    it("shows a refusal of the server beside the field it names", async () => {
        server.save.mockRejectedValue(new ManageApiError(400, undefined, undefined, {part: 0, field: "ClosesAt"}));
        page(); await ready();
        rename(1, "Відбір"); fireEvent.click(save());
        await waitFor(() => expect(within(block(1)).getByRole("alert").textContent).toBe(t("manage.schedule.error.rejected")));
    });

    it("recovers the draft after a reload and guards the unsaved navigation", async () => {
        const first = page(); await ready(); rename(1, "Відбір"); first.unmount();
        page(); await ready();
        expect(within(block(1)).getByRole("textbox", {name: t("manage.stages.name")})).toHaveProperty("value", "Відбір");
        fireEvent.click(screen.getByText("next")); expect(screen.getByText(t("manage.unsaved.title"))).toBeTruthy();
        fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", {name: t("common.cancel")}));
        expect(save()).toHaveProperty("disabled", false);
    });

    it("keeps later edits while a save runs, without adding a new part twice", async () => {
        let done!: () => void;
        const answer = server.save.getMockImplementation()!;
        server.save.mockImplementationOnce((eventID: string, input: ScheduleInput) => new Promise(resolve => {done = () => resolve(answer(eventID, input));}));
        page(); await ready();
        rename(1, "Відбір"); fireEvent.click(save());
        expect(button(t("common.busy.saving"))).toHaveProperty("disabled", true);
        rename(1, "Відбірковий");
        await act(async () => {done();});
        expect(within(block(1)).getByRole("textbox", {name: t("manage.stages.name")})).toHaveProperty("value", "Відбірковий");
        fireEvent.click(save());
        await waitFor(() => expect(sent()).toMatchObject({Version: "v2", Parts: [{ID: "part-1", Name: "Відбірковий"}]}));
    });

    describe("finish countdown", () => {
        const minutes = () => screen.getByRole("spinbutton", {name: t("manage.schedule.countdown.minutes")}) as HTMLInputElement;
        const pick = (option: string) => choose(screen, t("manage.schedule.countdown.finishSwitch"), t(option));

        it("asks the minutes for the last minutes only and keeps them", async () => {
            page(); await ready();
            fireEvent.change(minutes(), {target: {value: "45"}});
            pick("manage.schedule.countdown.whole");
            expect(screen.queryByRole("spinbutton", {name: t("manage.schedule.countdown.minutes")})).toBeNull();
            pick("manage.schedule.countdown.last");
            expect(minutes().value).toBe("45");
        });

        it("saves the whole time with invalid minutes using the saved value", async () => {
            page(); await ready();
            fireEvent.change(minutes(), {target: {value: "0"}});
            expect(save()).toHaveProperty("disabled", true);
            pick("manage.schedule.countdown.whole");
            expect(screen.queryByRole("alert")).toBeNull();
            fireEvent.click(save());
            await waitFor(() => expect(server.saveConfig).toHaveBeenCalledWith("event-a", expect.objectContaining({ShowFinishCountdown: true, FinishCountdownMode: "from_start", FinishCountdownMinutes: 30})));
        });

        it("hides the countdown with one choice and is clean again after returning", async () => {
            page(); await ready();
            pick("manage.schedule.countdown.off");
            expect(save()).toHaveProperty("disabled", false);
            pick("manage.schedule.countdown.last");
            expect(save()).toHaveProperty("disabled", true);
        });
    });
});

describe("the platform's window", () => {
    it("says nothing about the moderators' access and sends nothing about it", async () => {
        server.lifecycle = {...lifecycle, AccessFrom: "2026-10-01T08:00:00.000Z", AccessUntil: null};
        page(); await ready();
        expect(screen.queryByText("Доступ модераторів")).toBeNull();
        rename(1, "Відбір"); fireEvent.click(save());
        await waitFor(() => expect(server.save).toHaveBeenCalled());
        expect(Object.keys(sent()).sort()).toEqual(["JoinPolicy", "Parts", "PublishAt", "Version", "WithdrawAt"]);
    });
});

describe("time scoring and the end of the last part", () => {
    it("says at the field that the end cannot be taken away, and does not save", async () => {
        server.scoringMode = 3;
        page(); await ready();
        // The end of the last part is taken away.
        fireEvent.click(screen.getByRole("button", {name: new RegExp(`^${t("manage.stages.closes")}`)}));
        fireEvent.click(await screen.findByRole("button", {name: t("ui.dateTime.clear")}));
        expect(screen.getByText(t("manage.schedule.validation.endForScoring"))).toBeTruthy();
        expect(save()).toHaveProperty("disabled", true);
    });
});
