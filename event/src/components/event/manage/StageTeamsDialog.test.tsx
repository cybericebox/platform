// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {ApiErrorCode} from "@/api/apiErrors";
import {ManageApiError} from "@/api/manage";
import type {ManageStage, StageTeams} from "@/api/manageStages";
import {t} from "@/i18n/t";
import {StageTeamsDialog} from "./StageTeamsDialog";

const api = vi.hoisted(() => ({set: vi.fn(), copy: vi.fn(), preview: vi.fn(), get: vi.fn()}));
vi.mock("@/api/manageStages", async original => ({...await original<typeof import("@/api/manageStages")>(), setStageTeams: api.set, copyStageTeams: api.copy, previewStageTeams: api.preview, getStageTeams: api.get}));
vi.mock("@/api/manageTeams", () => ({getManageTeams: async () => ({Items: [{ID: "t3", Name: "Gamma"}, {ID: "t1", Name: "Alpha"}, {ID: "t2", Name: "Beta"}], NextCursor: null})}));
HTMLDialogElement.prototype.showModal ??= function () {this.setAttribute("open", "");};
HTMLDialogElement.prototype.close ??= function () {this.removeAttribute("open");};

const stage = (ID: string, Name: string, State: ManageStage["State"]) => ({ID, Name, State, OpensAt: "2026-10-01T10:00:00Z", ClosesAt: "2026-10-01T12:00:00Z"}) as ManageStage;
const parts = [stage("p1", "Відбір", "closed"), stage("p2", "", "upcoming")];
const ranked = (...ids: string[]) => ({FromPartID: null, TiedAtBoundary: [], Total: 3, ResultsFrozen: false, Teams: ids.map((id, i) => ({Place: i + 1, TeamID: id, Name: id, Rating: 90 - i, Points: 0}))});
const everybody: StageTeams = {Mode: 0, Count: 3, Teams: []};

function open(current: StageTeams = everybody) {
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><StageTeamsDialog eventID="e1" stage={parts[1]} others={parts} current={current} onClose={() => {}} /></QueryClientProvider>);
}
const box = (name: string) => screen.getByRole("checkbox", {name}) as HTMLInputElement;
const all = () => box(t("manage.stages.teams.everybody"));
const ready = () => screen.findByRole("checkbox", {name: "Alpha"});
const ticked = () => ["Alpha", "Beta", "Gamma"].filter(name => box(name).checked);
const save = () => fireEvent.click(screen.getByRole("button", {name: t("common.save")}));
const way = (key: "manual" | "rating" | "part") => fireEvent.click(screen.getByRole("radio", {name: t(`manage.stages.teams.way.${key}`)}));

beforeEach(() => {
    api.set.mockReset().mockResolvedValue({Mode: 1, Count: 1, Teams: []});
    api.copy.mockReset().mockResolvedValue({Mode: 1, Count: 1, Teams: []});
    api.get.mockReset().mockResolvedValue({Mode: 1, Count: 1, Teams: [{TeamID: "t3", Name: "Gamma", ReasonCode: "manual"}]});
    api.preview.mockReset().mockImplementation(async (_e: string, _s: string, input: {top?: number; tookPart?: boolean}) => input.tookPart ? ranked("t1") : input.top === 100000 ? ranked("t2", "t3", "t1") : ranked("t2", "t3"));
});
afterEach(cleanup);

describe("the teams of a part", () => {
    it("names an unnamed part by its number and takes everybody by the standing choice", async () => {
        open(); await ready();
        expect(screen.getByRole("heading", {name: t("manage.stages.teams.titleNumber", {n: 2})})).toBeTruthy();
        expect(all().checked).toBe(true);
        expect(ticked()).toEqual(["Alpha", "Beta", "Gamma"]);
        // By name, however the server sent them.
        expect(within(screen.getByRole("list", {name: t("manage.stages.teams.list")})).getAllByRole("listitem").map(row => row.textContent)).toEqual(["Alpha", "Beta", "Gamma"]);
        save();
        await waitFor(() => expect(api.set).toHaveBeenCalledWith("e1", "p2", {Mode: 0, TeamIDs: [], Confirm: false}));
    });

    it("turns into chosen teams when one is unticked, and asks for at least one", async () => {
        open(); await ready();
        fireEvent.click(box("Beta"));
        expect(all().checked).toBe(false);
        expect(screen.getByText(t("manage.stages.teams.chosenCount", {count: 2, total: 3}))).toBeTruthy();
        fireEvent.click(box("Alpha")); fireEvent.click(box("Gamma")); save();
        expect(screen.getByRole("alert").textContent).toBe(t("manage.stages.teams.noneChosen"));
        expect(api.set).not.toHaveBeenCalled();
    });

    it("marks by rating at once, in rating order, and saves with that reason", async () => {
        open(); await ready(); way("rating");
        await waitFor(() => expect(ticked()).toEqual(["Beta", "Gamma"]));
        const rows = within(screen.getByRole("list", {name: t("manage.stages.teams.list")})).getAllByRole("listitem").map(row => row.textContent);
        expect(rows[0]).toContain("Beta"); expect(rows[0]).toContain(t("manage.stages.rating.rank", {place: 1, rating: "90,0"}));
        expect((screen.getByLabelText(t("manage.stages.rating.topLabel")) as HTMLInputElement).value).toBe("10");
        save();
        await waitFor(() => expect(api.set).toHaveBeenCalledWith("e1", "p2", {Mode: 1, TeamIDs: ["t2", "t3"], Confirm: false, ReasonCode: "top_of_rating"}));
    });

    it("says a condition's marks were changed by hand and applies the condition again", async () => {
        open(); await ready(); way("rating");
        await waitFor(() => expect(ticked()).toEqual(["Beta", "Gamma"]));
        fireEvent.click(box("Alpha"));
        expect(screen.getByText(t("manage.stages.teams.edited"), {exact: false})).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: t("manage.stages.teams.reapply")}));
        expect(ticked()).toEqual(["Beta", "Gamma"]);
    });

    it("copies another part, and marks only who sent answers there", async () => {
        open(); await ready(); way("part");
        await waitFor(() => expect(ticked()).toEqual(["Gamma"]));
        fireEvent.click(box(t("manage.stages.teams.tookPartOnly")));
        await waitFor(() => expect(ticked()).toEqual(["Alpha"]));
        expect(api.preview).toHaveBeenCalledWith("e1", "p2", {from: "p1", tookPart: true});
        save();
        await waitFor(() => expect(api.copy).toHaveBeenCalledWith("e1", "p2", {FromPartID: "p1", TookPartOnly: true, Confirm: false}));
    });

    it("shows a refusal of the server and keeps the number filled", async () => {
        api.preview.mockReset().mockRejectedValue(new ManageApiError(400, ApiErrorCode.RatingPreviewInvalid));
        open(); await ready(); way("rating");
        expect((await screen.findByRole("alert")).textContent).toBe(t("manage.stages.rating.ruleInvalid"));
        const number = screen.getByLabelText(t("manage.stages.rating.topLabel")) as HTMLInputElement;
        fireEvent.change(number, {target: {value: ""}}); fireEvent.blur(number);
        expect(number.value).toBe("10");
    });

    it("asks before teams lose an open part", async () => {
        api.set.mockRejectedValueOnce(new ManageApiError(409, ApiErrorCode.StageTeamsConfirm, undefined, {teams: 1, names: ["Beta"]}));
        open(); await ready(); fireEvent.click(box("Beta")); save();
        await screen.findByText(t("manage.stages.teams.confirmTitle"));
        fireEvent.click(screen.getByRole("button", {name: t("manage.stages.teams.confirmAction")}));
        await waitFor(() => expect(api.set).toHaveBeenLastCalledWith("e1", "p2", {Mode: 1, TeamIDs: ["t3", "t1"], Confirm: true}));
    });
});
