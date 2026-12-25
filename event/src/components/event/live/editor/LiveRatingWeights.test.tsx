// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {ManageApiError} from "@/api/manage";
import type {ManageStage} from "@/api/manageStages";
import {LiveRatingWeights} from "./LiveRatingWeights";

const api = vi.hoisted(() => ({list: vi.fn(), update: vi.fn()}));
vi.mock("@/api/manageStages", async importOriginal => ({...await importOriginal<typeof import("@/api/manageStages")>(), getManageStages: api.list, updateManageStage: api.update}));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open"); };
afterEach(() => {cleanup(); vi.clearAllMocks();});

const part = (n: number, weight = 1): ManageStage => ({ID: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, Name: `Частина ${n}`, StartMode: 0, StartedAt: null, CountdownSeconds: 0, OpensAt: "", ClosesAt: "", OpensWithEvent: false, ClosesWithEvent: false,
    LabRetentionMinutes: null, State: "open", First: false, Last: false, DeployLeadMinutes: 0, RatingWeight: weight});

function mount(stages: ManageStage[]) {
    api.list.mockResolvedValue(stages);
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><LiveRatingWeights eventID="e" disabled={false} /></QueryClientProvider>);
}
const type = async (label: string, value: string) => {
    const input = await screen.findByLabelText(label) as HTMLInputElement;
    await act(async () => {fireEvent.change(input, {target: {value}}); fireEvent.blur(input);});
};

describe("LiveRatingWeights", () => {
    it("shows nothing for an event with one part", async () => {
        mount([part(1)]);
        await waitFor(() => expect(api.list).toHaveBeenCalled());
        expect(screen.queryByText("Вага частин")).toBeNull();
    });

    it("saves a weight of a part at once", async () => {
        mount([part(1), part(2)]);
        api.update.mockResolvedValue(part(2, 3));
        await type("Частина 2", "3");
        await waitFor(() => expect(api.update).toHaveBeenCalledWith("e", part(2).ID, {RatingWeight: 3}));
    });

    it("refuses a weight out of range beside its field and sends nothing", async () => {
        mount([part(1), part(2)]);
        await type("Частина 1", "101");
        expect((await screen.findByRole("alert")).textContent).toBe("Вага має бути цілим числом від 0 до 100.");
        expect((screen.getByLabelText("Частина 1") as HTMLInputElement).getAttribute("aria-invalid")).toBe("true");
        expect(api.update).not.toHaveBeenCalled();
    });

    it("asks before it moves the places of a part that has begun, then sends the confirmation", async () => {
        mount([part(1), part(2)]);
        api.update.mockRejectedValueOnce(new ManageApiError(409, 71195)).mockResolvedValueOnce(part(1, 0));
        await type("Частина 1", "0");
        expect(await screen.findByText("Змінити вагу частини, що вже почалася?")).toBeTruthy();
        await act(async () => {fireEvent.click(screen.getByRole("button", {name: "Змінити"}));});
        await waitFor(() => expect(api.update).toHaveBeenLastCalledWith("e", part(1).ID, {RatingWeight: 0, ConfirmRating: true}));
    });
});
