// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen} from "@testing-library/react";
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

const base = {...fixtureChallenge, SolvedAt: null, Infrastructure: false, MaxAttempts: null, AttemptsLeft: null};
const asText = (over: Record<string, unknown> = {}, answer: Record<string, unknown> = {}) => ({...base, ...over, Snapshot: {...base.Snapshot, answer: {type: "text" as const, input_hint: "Опишіть кроки", reviewed: true, accept_automatically: false, ...answer}}});
const client = new QueryClient();
const modal = (challenge: typeof base) => <QueryClientProvider client={client}>
    <ChallengeModal challenge={challenge} eventID="e" mode="participant" teamMode finished={false} showDifficulty showHints hintChargeMode="reward" onClose={() => {}} onAccepted={() => {}} onRejected={() => {}} />
</QueryClientProvider>;

describe("the field a question needs", () => {
    it("is one line with ICE{…} for a flag", () => {
        render(modal(base));
        const field = screen.getByLabelText("Відповідь") as HTMLInputElement;
        expect(field.tagName).toBe("INPUT");
        expect(field.placeholder).toBe("ICE{…}");
    });

    it("is several lines for a text, with the words of the author, and Ctrl+Enter sends", async () => {
        api.submit.mockResolvedValue({Correct: false, FirstSolve: false, Pending: true, LastAnswer: null, Lab: null});
        render(modal(asText()));
        const field = screen.getByLabelText("Відповідь") as HTMLTextAreaElement;
        expect(field.tagName).toBe("TEXTAREA");
        expect(field.placeholder).toBe("Опишіть кроки");
        fireEvent.change(field, {target: {value: "Перший рядок\nДругий рядок"}});
        // Plain Enter is a new line, not a send.
        fireEvent.keyDown(field, {key: "Enter"});
        expect(api.submit).not.toHaveBeenCalled();
        await act(async () => {fireEvent.keyDown(field, {key: "Enter", ctrlKey: true});});
        expect(api.submit).toHaveBeenCalledTimes(1);
        expect(api.submit.mock.calls[0][2]).toBe("Перший рядок\nДругий рядок");
        expect(screen.getByText("Відповідь надіслано на перевірку")).toBeTruthy();
    });

    it("sends with Cmd+Enter too", async () => {
        api.submit.mockResolvedValue({Correct: false, FirstSolve: false, Pending: true, LastAnswer: null, Lab: null});
        render(modal(asText()));
        const field = screen.getByLabelText("Відповідь");
        fireEvent.change(field, {target: {value: "x"}});
        await act(async () => {fireEvent.keyDown(field, {key: "Enter", metaKey: true});});
        expect(api.submit).toHaveBeenCalledTimes(1);
    });

    it("keeps the limit of the server: shows the count and does not send a longer answer", async () => {
        render(modal(asText({AnswerMaxBytes: 10})));
        const field = screen.getByLabelText("Відповідь");
        fireEvent.change(field, {target: {value: "абвгде"}});
        // Six Cyrillic letters are twelve bytes.
        expect(screen.getByText("12 / 10")).toBeTruthy();
        await act(async () => {fireEvent.keyDown(field, {key: "Enter", ctrlKey: true});});
        expect(api.submit).not.toHaveBeenCalled();
        expect(screen.getByText("Відповідь задовга: не більше 10 байт")).toBeTruthy();
    });

    it("shows the last answer above the field with the wait for a person, and the words of the checker when it was returned", () => {
        const sent = {Answer: "Моя відповідь\nу два рядки", Correct: false, At: "2026-12-22T10:00:00Z", ByName: "Іра"};
        const {unmount} = render(modal(asText({LastAnswer: sent, ReviewPending: true})));
        expect(screen.getByText("Відповідь на перевірці")).toBeTruthy();
        expect(screen.getByText(/Моя відповідь/)).toBeTruthy();
        unmount();
        render(modal(asText({LastAnswer: sent, ReviewReturnReason: "Додайте деталі"})));
        expect(screen.getByText("Повернуто: Додайте деталі")).toBeTruthy();
        expect(screen.queryByText("Відповідь на перевірці")).toBeNull();
    });

    it("says an answer to a text is rejected in its own words", async () => {
        api.submit.mockResolvedValue({Correct: false, FirstSolve: false, Pending: false, LastAnswer: null, Lab: null});
        render(modal(asText({}, {reviewed: false})));
        fireEvent.change(screen.getByLabelText("Відповідь"), {target: {value: "x"}});
        await act(async () => {fireEvent.click(screen.getByRole("button", {name: "Надіслати"}));});
        expect(screen.getByText("Відповідь не прийнято")).toBeTruthy();
    });
});
