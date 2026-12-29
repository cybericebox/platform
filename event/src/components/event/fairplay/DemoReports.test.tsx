// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

const api = vi.hoisted(() => ({own: vi.fn(), send: vi.fn(), update: vi.fn()}));
vi.mock("@/api/participantFairplay", async importOriginal => ({...await importOriginal<typeof import("@/api/participantFairplay")>(), getOwnReports: api.own, sendReport: api.send}));
vi.mock("@/components/event/ParticipantPreview", () => ({useParticipantPreview: () => ({active: true, state: {reports: []}, update: api.update})}));
const {FairPlayReports} = await import("./FairPlayReports");
HTMLDialogElement.prototype.showModal = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () { this.open = false; };
afterEach(cleanup);

describe("reports in the demonstration", () => {
    it("has the card of a participant and sends nothing to the server", () => {
        render(<QueryClientProvider client={new QueryClient()}><FairPlayReports eventID="e1" /></QueryClientProvider>);
        fireEvent.click(screen.getByRole("button", {name: "Повідомити про проблему"}));
        fireEvent.change(screen.getByRole("textbox"), {target: {value: "Не відкривається завдання"}});
        fireEvent.click(screen.getByRole("button", {name: "Надіслати"}));
        expect(api.update).toHaveBeenCalledWith({reports: [expect.objectContaining({Kind: "problem", Body: "Не відкривається завдання"})]});
        expect(api.own).not.toHaveBeenCalled();
        expect(api.send).not.toHaveBeenCalled();
    });
});
