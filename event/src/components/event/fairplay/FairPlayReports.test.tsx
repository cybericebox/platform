// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {ManageApiError} from "@/api/manage";
import {ownReportSchema, reportError} from "@/api/participantFairplay";

const api = vi.hoisted(() => ({list: vi.fn(), send: vi.fn()}));
vi.mock("@/api/participantFairplay", async importOriginal => ({...await importOriginal<typeof import("@/api/participantFairplay")>(), getOwnReports: () => api.list(), sendReport: (...a: unknown[]) => api.send(...a)}));

const {FairPlayReports} = await import("./FairPlayReports");
const {TeamNotice} = await import("./TeamNotice");
beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {this.open = true;};
    HTMLDialogElement.prototype.close = function () {this.open = false;};
});
afterEach(() => { cleanup(); Object.values(api).forEach(mock => mock.mockReset()); });

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const mount = (canAppeal = true) => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><FairPlayReports eventID="e1" canAppeal={canAppeal} /></QueryClientProvider>);

describe("FairPlayReports", () => {
    it("lists the reports with their answers", async () => {
        api.list.mockResolvedValue([ownReportSchema.parse({ID: ID(1), Kind: "problem", Body: "Машина не стартує", Status: "answered", Answer: "Перезапустили", CreatedAt: "2026-10-01T10:00:00Z"}), ownReportSchema.parse({ID: ID(2), Kind: "appeal", Body: "Незгода", CreatedAt: "2026-10-01T11:00:00Z"})]);
        mount();
        expect(await screen.findByText("Машина не стартує")).toBeTruthy();
        expect(screen.getByText("Перезапустили")).toBeTruthy();
        expect(screen.getByText("Чекає на відповідь")).toBeTruthy();
    });
    it("says that the texts were deleted once the server erased them", async () => {
        api.list.mockResolvedValue([ownReportSchema.parse({ID: ID(1), Kind: "problem", Body: "", Status: "answered", Answer: "", CreatedAt: "2026-10-01T10:00:00Z"})]);
        mount();
        expect(await screen.findAllByText("Текст видалено")).toHaveLength(2);
    });
    it("offers the disagreement only when there is a decision to disagree with", async () => {
        api.list.mockResolvedValue([]);
        mount(false);
        await screen.findByRole("button", {name: "Повідомити про проблему"});
        expect(screen.queryByRole("button", {name: "Незгода з рішенням"})).toBeNull();
    });
    it("asks for a text beside the field and sends a problem", async () => {
        api.list.mockResolvedValue([]); api.send.mockResolvedValue({});
        mount();
        fireEvent.click(await screen.findByRole("button", {name: "Повідомити про проблему"}));
        fireEvent.click(screen.getByRole("button", {name: "Надіслати"}));
        expect((await screen.findByLabelText("Що сталося")).getAttribute("aria-invalid")).toBe("true");
        expect(api.send).not.toHaveBeenCalled();
        fireEvent.change(screen.getByLabelText("Що сталося"), {target: {value: "Не відкривається"}});
        fireEvent.click(screen.getByRole("button", {name: "Надіслати"}));
        await waitFor(() => expect(api.send).toHaveBeenCalledWith("e1", {Kind: "problem", Body: "Не відкривається"}));
    });
    it("says in the dialog that five reports already wait, and that there is no decision to disagree with", async () => {
        api.list.mockResolvedValue([]);
        api.send.mockRejectedValueOnce(new ManageApiError(409, reportError.limit)).mockRejectedValueOnce(new ManageApiError(409, reportError.noDecision));
        mount();
        fireEvent.click(await screen.findByRole("button", {name: "Незгода з рішенням"}));
        fireEvent.change(screen.getByLabelText("З чим ви не згодні"), {target: {value: "Текст"}});
        fireEvent.click(screen.getByRole("button", {name: "Надіслати"}));
        expect(await screen.findByText(/Забагато звернень/)).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Надіслати"}));
        expect(await screen.findByText(/ще немає рішення/)).toBeTruthy();
    });
});

describe("TeamNotice", () => {
    it("shows the line of the server only when there is one", () => {
        const view = render(<TeamNotice notice="" />);
        expect(view.container.textContent).toBe("");
        view.rerender(<TeamNotice notice="Команду призупинено" />);
        expect(screen.getByText("Команду призупинено")).toBeTruthy();
    });
});
