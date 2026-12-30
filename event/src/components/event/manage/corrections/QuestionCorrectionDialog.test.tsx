// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {ManageApiError} from "@/api/manage";

const api = vi.hoisted(() => ({preview: vi.fn(), apply: vi.fn(), list: vi.fn(), choices: vi.fn()}));
vi.mock("@/api/manageCorrections", async importOriginal => ({...await importOriginal<typeof import("@/api/manageCorrections")>(), previewCorrection: (...args: unknown[]) => api.preview(...args), applyCorrection: (...args: unknown[]) => api.apply(...args), listCorrections: () => api.list(), listQuestionChoices: () => api.choices()}));

const {QuestionCorrectionDialog, correctionLine} = await import("./QuestionCorrectionDialog");

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
afterEach(() => { cleanup(); Object.values(api).forEach(mock => mock.mockReset()); });

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const preview = (over: Record<string, unknown> = {}) => ({Fingerprint: "fp1", AttemptsJudged: 3, TeamsNewlySolved: 2, TeamsSolvedEarlier: 0, TeamsUnsolved: 0, HintsRefunded: 0, TeamsInformed: 2, Teams: [{TeamID: ID(1), TeamName: "Сьома зміна", PlaceBefore: 5, PlaceAfter: 3, PointsBefore: 100, PointsAfter: 250, SolvedBefore: 4, SolvedAfter: 5}], ...over});
const mount = (onClose = vi.fn()) => {
    api.list.mockResolvedValue([]);
    // A typed question has no items to choose from.
    if (!api.choices.getMockImplementation()) api.choices.mockRejectedValue(new ManageApiError(409, 1963));
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><QuestionCorrectionDialog eventID="e1" challengeID={ID(9)} challengeName="Звіт" open onClose={onClose} /></QueryClientProvider>);
    return onClose;
};

describe("QuestionCorrectionDialog", () => {
    it("asks what to do, shows what changes with the table of places, and confirms with the reason and the fingerprint", async () => {
        api.preview.mockResolvedValue(preview());
        api.apply.mockResolvedValue({ID: ID(7), Preview: preview()});
        const onClose = mount();
        fireEvent.change(await screen.findByLabelText("Відповідь"), {target: {value: " ICE{ok} "}});
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        expect(await screen.findByText("Сьома зміна")).toBeTruthy();
        expect(api.preview).toHaveBeenCalledWith("e1", {ChallengeID: ID(9), Kind: "answer", Answer: "ICE{ok}"});
        expect(screen.getByText("5 → 3")).toBeTruthy();
        expect(screen.getByText("100 → 250")).toBeTruthy();
        // Only what the table does not show: answers judged again, teams told.
        expect(screen.getByText("Перевірено 3 відповіді")).toBeTruthy();
        expect(screen.getByText("Про це дізнаються 2 команди")).toBeTruthy();
        expect(screen.queryByText(/зарахують питання/)).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Підтвердити"}));
        expect(await screen.findByText("Напишіть причину")).toBeTruthy();
        expect(api.apply).not.toHaveBeenCalled();
        fireEvent.change(screen.getByLabelText("Причина"), {target: {value: "Помилка в умові"}});
        fireEvent.click(screen.getByRole("button", {name: "Підтвердити"}));
        await waitFor(() => expect(api.apply).toHaveBeenCalledWith("e1", {ChallengeID: ID(9), Kind: "answer", Answer: "ICE{ok}", Reason: "Помилка в умові", Fingerprint: "fp1", Notify: true}));
        await waitFor(() => expect(onClose).toHaveBeenCalled());
    });
    it("lets the organizer switch off the message to the teams, and says it is on by default", async () => {
        api.preview.mockResolvedValue(preview());
        api.apply.mockResolvedValue({ID: ID(7), Preview: preview()});
        mount();
        fireEvent.change(await screen.findByLabelText("Відповідь"), {target: {value: "ICE{ok}"}});
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        const tick = await screen.findByLabelText("Повідомити команди") as HTMLInputElement;
        expect(tick.checked).toBe(true);
        fireEvent.click(tick);
        // Switched off: nobody is told, so the line about the teams told goes away too.
        expect(screen.queryByText("Про це дізнаються 2 команди")).toBeNull();
        fireEvent.change(screen.getByLabelText("Причина"), {target: {value: "Помилка в умові"}});
        fireEvent.click(screen.getByRole("button", {name: "Підтвердити"}));
        await waitFor(() => expect(api.apply).toHaveBeenCalledWith("e1", expect.objectContaining({Notify: false})));
    });
    it("opened at a chosen action, carries its name and asks no kind", async () => {
        api.list.mockResolvedValue([]);
        api.choices.mockRejectedValue(new ManageApiError(409, 1963));
        render(<QueryClientProvider client={new QueryClient()}><QuestionCorrectionDialog kind="withdraw" eventID="e1" challengeID={ID(9)} challengeName="Звіт" open onClose={vi.fn()} /></QueryClientProvider>);
        expect(await screen.findByRole("dialog", {name: "Зняти завдання"})).toBeTruthy();
        expect(document.querySelector('input[name="correction-kind"]')).toBeNull();
        expect(screen.getByLabelText(/Залишити зараховане/)).toBeTruthy();
    });
    it("needs the answer before the preview, with the error beside the field", async () => {
        mount();
        await screen.findByLabelText("Відповідь");
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        expect(await screen.findByText("Напишіть відповідь")).toBeTruthy();
        expect(screen.getByLabelText("Відповідь").getAttribute("aria-invalid")).toBe("true");
        expect(api.preview).not.toHaveBeenCalled();
    });
    it("withdraws with the chosen mode", async () => {
        api.preview.mockResolvedValue(preview({Teams: [], TeamsNewlySolved: 0, AttemptsJudged: 0, TeamsInformed: 0}));
        mount();
        fireEvent.click(await screen.findByLabelText(/Зняти завдання/));
        fireEvent.click(screen.getByLabelText(/Анулювати розвʼязання/));
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        expect(await screen.findByText("Нічого не зміниться")).toBeTruthy();
        expect(api.preview).toHaveBeenCalledWith("e1", {ChallengeID: ID(9), Kind: "withdraw", Mode: "void"});
    });
    it("looks again when the results changed meanwhile (409), and says so", async () => {
        api.preview.mockResolvedValueOnce(preview()).mockResolvedValueOnce(preview({Fingerprint: "fp2"}));
        api.apply.mockRejectedValue(new ManageApiError(409, 1964));
        mount();
        fireEvent.change(await screen.findByLabelText("Відповідь"), {target: {value: "x"}});
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        await screen.findByText("Сьома зміна");
        fireEvent.change(screen.getByLabelText("Причина"), {target: {value: "r"}});
        fireEvent.click(screen.getByRole("button", {name: "Підтвердити"}));
        expect((await screen.findByRole("alert")).textContent).toBe("Результати змінилися. Перегляньте таблицю ще раз");
        await waitFor(() => expect(api.preview).toHaveBeenCalledTimes(2));
    });
    it("waits calmly for the time the server names and asks once more when the preview is refused with a 429", async () => {
        api.preview.mockRejectedValueOnce(new ManageApiError(429, 1970, 1)).mockResolvedValueOnce(preview());
        mount();
        fireEvent.change(await screen.findByLabelText("Відповідь"), {target: {value: "x"}});
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        expect((await screen.findByRole("status")).textContent).toBe("Перевірка зайнята, спробуємо ще раз за мить");
        expect(screen.queryByRole("alert")).toBeNull();
        expect(await screen.findByText("Сьома зміна", {}, {timeout: 4000})).toBeTruthy();
        expect(api.preview).toHaveBeenCalledTimes(2);
    });
    it("retries only once: a second 429 shows the server's text and stops", async () => {
        api.preview.mockRejectedValue(new ManageApiError(429, 1971, 1));
        mount();
        fireEvent.change(await screen.findByLabelText("Відповідь"), {target: {value: "x"}});
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        expect((await screen.findByRole("alert", {}, {timeout: 4000})).textContent).toBe("Перегляд триває надто довго, спробуйте пізніше");
        expect(api.preview).toHaveBeenCalledTimes(2);
        expect(screen.queryByRole("status")).toBeNull();
        // the organizer may ask again by hand
        expect(screen.getByRole("button", {name: "Далі"})).toBeTruthy();
    });
    it("offers to undo only when there is an earlier correction", async () => {
        api.list.mockResolvedValue([{ID: ID(5), ChallengeID: ID(9), Kind: "answer", Answer: "ICE{late}", Mode: null, UndoesID: null, Reason: "Пізня відповідь", CreatedBy: ID(1), CreatedAt: "2026-10-01T10:00:00Z", Standing: true}, {ID: ID(6), ChallengeID: ID(9), Kind: "answer", Answer: "ICE{undone}", Mode: null, UndoesID: null, Reason: "Скасована", CreatedBy: ID(1), CreatedAt: "2026-10-01T09:00:00Z", Standing: false}]);
        api.preview.mockResolvedValue(preview());
        render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><QuestionCorrectionDialog eventID="e1" challengeID={ID(9)} challengeName="Звіт" open onClose={vi.fn()} /></QueryClientProvider>);
        fireEvent.click(await screen.findByLabelText(/Скасувати правку/));
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        expect(await screen.findByText("Оберіть правку")).toBeTruthy();
        expect(screen.queryByLabelText(/ICE\{undone\}/)).toBeNull();
        // The window of the attempts names no accepted value.
        expect(screen.queryByText(/ICE\{late\}/)).toBeNull();
        fireEvent.click(screen.getByLabelText(/Ще одна відповідь/));
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        await waitFor(() => expect(api.preview).toHaveBeenCalledWith("e1", {ChallengeID: ID(9), Kind: "undo", CorrectionID: ID(5)}));
    });

    const choices = (type: "one" | "many" | "match") => ({Type: type, Variants: [0, 1].map(index => ({
        VariantIndex: index, Teams: 2 + index, Options: [{ID: ID(10 * index + 1), Text: `Альфа ${index + 1}`}, {ID: ID(10 * index + 2), Text: `Бета ${index + 1}`}],
        Left: [], Right: [], Key: {Options: [ID(10 * index + 1)], Matches: []}, Accepted: [],
    }))});

    it("accepts another set of options of a variant", async () => {
        api.choices.mockResolvedValue(choices("many"));
        api.preview.mockResolvedValue(preview());
        api.apply.mockResolvedValue({ID: ID(7), Preview: preview()});
        mount();
        await screen.findByLabelText("Бета 1");
        expect(screen.queryByText(/Правильна відповідь/)).toBeNull();
        expect(screen.queryByLabelText("Відповідь")).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        expect(await screen.findByText("Оберіть хоча б одну відповідь")).toBeTruthy();
        expect(api.preview).not.toHaveBeenCalled();
        fireEvent.click(screen.getByLabelText("Бета 1"));
        fireEvent.click(screen.getByRole("button", {name: "Далі"}));
        await waitFor(() => expect(api.preview).toHaveBeenCalledWith("e1", {ChallengeID: ID(9), Kind: "answer", Choice: {Options: [ID(2)]}, VariantIndex: 0}));
        fireEvent.change(await screen.findByLabelText("Причина"), {target: {value: "Помилка в ключі"}});
        fireEvent.click(screen.getByRole("button", {name: "Підтвердити"}));
        await waitFor(() => expect(api.apply).toHaveBeenCalledWith("e1", {ChallengeID: ID(9), Kind: "answer", Choice: {Options: [ID(2)]}, VariantIndex: 0, Reason: "Помилка в ключі", Fingerprint: "fp1", Notify: true}));
    });

    it("shows what is right when opened from the task, not from the attempts", async () => {
        api.list.mockResolvedValue([]);
        api.choices.mockResolvedValue(choices("many"));
        render(<QueryClientProvider client={new QueryClient()}><QuestionCorrectionDialog kind="answer" eventID="e1" challengeID={ID(9)} challengeName="Звіт" open onClose={vi.fn()} /></QueryClientProvider>);
        expect(await screen.findByText("Правильна відповідь: Альфа 1")).toBeTruthy();
    });

    it("says in words what an earlier correction of a choice accepted", () => {
        const item = {Kind: "answer" as const, Answer: null, Mode: null, VariantIndex: 1, Choice: {Options: [ID(12)], Matches: []}};
        expect(correctionLine(item, choices("one").Variants.map(variant => ({...variant, Accepted: []})))).toBe("Відповідь «Бета 2»");
        expect(correctionLine(item)).toBe("Ще одна відповідь");
    });
});
