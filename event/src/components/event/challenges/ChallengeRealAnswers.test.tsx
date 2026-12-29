// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {fixtureChallenge} from "./fixtures/challengeFixture";

const api = vi.hoisted(() => ({submit: vi.fn()}));
vi.mock("@/components/event/vpn/EventVpn", () => ({useEventVpn: () => ({available: false, openVpn: () => {}})}));
vi.mock("@/utils/origins", async importOriginal => ({...await importOriginal<typeof import("@/utils/origins")>(), requireApiOrigin: () => "https://api.test"}));
vi.mock("@/api/taskOpenedBeacon", () => ({reportTaskOpened: () => {}}));
vi.mock("@/api/participantChallenges", async importOriginal => ({
    ...await importOriginal<typeof import("@/api/participantChallenges")>(),
    getOwnChallengeLab: () => new Promise(() => {}),
    submitChallenge: (...args: unknown[]) => api.submit(...args),
}));

const {ChallengeModal} = await import("./ChallengeModal");

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
afterEach(() => {cleanup(); api.submit.mockReset();});

const open = {...fixtureChallenge, SolvedAt: null, Infrastructure: false, MaxAttempts: null, AttemptsLeft: null};
const client = new QueryClient();
const modal = (challenge: typeof open) => <QueryClientProvider client={client}>
    <ChallengeModal challenge={challenge} eventID="e" mode="participant" teamMode finished={false} showDifficulty showHints hintChargeMode="reward" onClose={() => {}} onAccepted={() => {}} onRejected={() => {}} />
</QueryClientProvider>;

describe("what the server says about an answer and a question", () => {
    it("says a withdrawn question takes no answers, and still shows its text", () => {
        render(modal({...open, Withdrawn: true}));
        expect(screen.getByText(/Завдання скасовано/)).toBeTruthy();
        expect(screen.queryByLabelText("Відповідь")).toBeNull();
        expect(screen.queryByRole("button", {name: "Надіслати"})).toBeNull();
    });

    it("holds the last answer of the team in the field, marked when it was wrong, without who sent it", () => {
        render(modal({...open, LastAnswer: {Answer: "ICE{old}", Correct: false, At: "2026-12-22T10:00:00Z", ByName: "Іра"}}));
        const field = screen.getByLabelText("Відповідь") as HTMLInputElement;
        expect(field.value).toBe("ICE{old}");
        expect(field.getAttribute("aria-invalid")).toBe("true");
        expect(screen.getByText("Неправильно")).toBeTruthy();
        expect(screen.getByRole("button", {name: "Надіслати ще раз"})).toBeTruthy();
        expect(document.body.textContent).not.toContain("Іра");
    });
});
