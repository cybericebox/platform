// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {ManageApiError} from "@/api/manage";

const api = vi.hoisted(() => ({queue: vi.fn(), decide: vi.fn(), me: vi.fn()}));
vi.mock("@/api/manageAttempts", async importOriginal => ({...await importOriginal<typeof import("@/api/manageAttempts")>(), getReviewQueue: () => api.queue(), decideManageAttempt: (...args: unknown[]) => api.decide(...args)}));
vi.mock("@/api/clientAuth", async importOriginal => ({...await importOriginal<typeof import("@/api/clientAuth")>(), getCurrentUser: () => api.me()}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1", Name: "Cup"}, canManage: true, canExport: true})}));

const {AnswerReview} = await import("./AnswerReview");

afterEach(() => { cleanup(); Object.values(api).forEach(mock => mock.mockReset()); });

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const item = (n: number, team: string, over: Record<string, unknown> = {}) => ({ID: ID(n), EventTeamID: ID(100 + n), TeamName: team, TeamChallengeID: ID(200 + n), EventChallengeID: ID(300 + n), ChallengeName: "Звіт", EventExerciseID: ID(400 + n), UserID: ID(500 + n), ParticipantName: "Іван", Answer: `answer of ${team}`, ExpectedFlag: null, AutomaticCorrect: false, Decision: "automatic", DecisionReason: null, DecidedBy: null, DecidedAt: null, Correct: false, ReceivedAt: `2026-10-01T10:0${n}:00Z`, Reviewed: true, ReviewPending: true, DecisionID: null, ...over});
const page = (...items: unknown[]) => ({Items: items, Total: items.length});
const mount = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><AnswerReview /></QueryClientProvider>);

describe("AnswerReview", () => {
    it("shows the oldest answer first and opens the next one by itself after a verdict", async () => {
        api.queue.mockResolvedValue(page(item(2, "Second"), item(1, "First")));
        api.decide.mockResolvedValue({});
        mount();
        expect(await screen.findByRole("heading", {level: 2, name: "First"})).toBeTruthy();
        expect(screen.getByText("answer of First")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {name: "Прийняти"}));
        await waitFor(() => expect(api.decide).toHaveBeenCalledWith("e1", ID(1), "accepted", "", null));
        expect(await screen.findByRole("heading", {level: 2, name: "Second"})).toBeTruthy();
    });
    it("returns an answer only with a reason, shown beside its field, and tells that the team reads it", async () => {
        api.queue.mockResolvedValue(page(item(1, "First")));
        api.decide.mockResolvedValue({});
        mount();
        await screen.findByText("answer of First");
        // Before «Повернути» there is no reason field, only the two buttons.
        expect(screen.queryByRole("textbox")).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Повернути"}));
        expect(await screen.findByText("Причину побачить команда")).toBeTruthy();
        expect(document.activeElement).toBe(screen.getByRole("textbox"));
        // «Повернути» is now the main button and «Скасувати» stands in place of «Прийняти».
        expect(screen.queryByRole("button", {name: "Прийняти"})).toBeNull();
        expect(screen.getByRole("button", {name: "Повернути"}).className).toContain("ib-btn--primary");
        fireEvent.click(screen.getByRole("button", {name: "Повернути"}));
        expect(await screen.findByText("Напишіть причину")).toBeTruthy();
        expect(screen.getByRole("textbox").getAttribute("aria-invalid")).toBe("true");
        expect(api.decide).not.toHaveBeenCalled();
        fireEvent.change(screen.getByRole("textbox"), {target: {value: "  Додайте хеш  "}});
        fireEvent.click(screen.getByRole("button", {name: "Повернути"}));
        await waitFor(() => expect(api.decide).toHaveBeenCalledWith("e1", ID(1), "rejected", "Додайте хеш", null));
    });
    it("says another reviewer decided first, with the time, and moves on", async () => {
        api.queue.mockResolvedValueOnce(page(item(1, "First"), item(2, "Second"))).mockResolvedValue(page(item(2, "Second")));
        api.me.mockResolvedValue({ID: ID(900)});
        api.decide.mockRejectedValue(new ManageApiError(409, 71960, undefined, {decided_by: ID(901), decided_at: "2026-10-01T10:30:00Z"}));
        mount();
        await screen.findByText("answer of First");
        fireEvent.click(screen.getByRole("button", {name: "Прийняти"}));
        expect((await screen.findByRole("alert")).textContent).toMatch(/^Цю відповідь уже вирішив інший перевіряючий о \d{2}:\d{2}$/);
        expect(await screen.findByRole("heading", {level: 2, name: "Second"})).toBeTruthy();
    });
    it("shows what was asked and the big task above the answer", async () => {
        api.queue.mockResolvedValue(page(item(1, "First", {BigTaskName: "Нічна зміна", QuestionText: {root: {type: "root", children: [{type: "paragraph", children: [{type: "text", text: "Опишіть, що саме ви знайшли в журналі"}]}]}}})));
        mount();
        expect(await screen.findByText("Опишіть, що саме ви знайшли в журналі")).toBeTruthy();
        expect(screen.getByText(/^Нічна зміна · Звіт/)).toBeTruthy();
    });
    it("names the reviewer who decided first when the server says who", async () => {
        api.queue.mockResolvedValueOnce(page(item(1, "First"), item(2, "Second"))).mockResolvedValue(page(item(2, "Second")));
        api.me.mockResolvedValue({ID: ID(900)});
        api.decide.mockRejectedValue(new ManageApiError(409, 71960, undefined, {decided_by: ID(901), decided_by_name: "Андрій", decided_at: "2026-10-01T10:30:00Z"}));
        mount();
        await screen.findByText("answer of First");
        fireEvent.click(screen.getByRole("button", {name: "Прийняти"}));
        expect((await screen.findByRole("alert")).textContent).toMatch(/^Цю відповідь уже вирішив\(ла\) Андрій о \d{2}:\d{2}$/);
    });
    it("keeps the answer on the screen when the queue refreshes without it, and turns the decisions off", async () => {
        api.queue.mockResolvedValueOnce(page(item(1, "First"), item(2, "Second"))).mockResolvedValue(page(item(2, "Second")));
        api.decide.mockResolvedValue({});
        mount();
        await screen.findByText("answer of First");
        fireEvent.click(screen.getByRole("button", {name: "Повернути"}));
        fireEvent.change(screen.getByRole("textbox"), {target: {value: "Мій текст причини"}});
        // Somebody else decided First; the queue refreshes (focus returns to the window).
        window.dispatchEvent(new Event("visibilitychange"));
        await waitFor(() => expect(api.queue).toHaveBeenCalledTimes(2));
        expect(await screen.findByText("Уже перевірено")).toBeTruthy();
        expect(screen.getByText("answer of First")).toBeTruthy();
        expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("Мій текст причини");
        expect(screen.queryByRole("button", {name: "Прийняти"})).toBeNull();
        expect(screen.queryByRole("button", {name: "Повернути"})).toBeNull();
        expect(api.decide).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", {name: "Наступна відповідь"}));
        expect(await screen.findByRole("heading", {level: 2, name: "Second"})).toBeTruthy();
        expect(api.decide).not.toHaveBeenCalled();
    });
    it("does not swap the shown answer for the first of a refreshed queue", async () => {
        api.queue.mockResolvedValueOnce(page(item(2, "Second"))).mockResolvedValue(page(item(1, "Older"), item(2, "Second")));
        mount();
        expect(await screen.findByRole("heading", {level: 2, name: "Second"})).toBeTruthy();
        window.dispatchEvent(new Event("visibilitychange"));
        await waitFor(() => expect(api.queue).toHaveBeenCalledTimes(2));
        expect(screen.getByRole("heading", {level: 2, name: "Second"})).toBeTruthy();
    });
    it("is a plain empty state when nothing waits", async () => {
        api.queue.mockResolvedValue(page());
        mount();
        expect(await screen.findByText("Немає відповідей на перевірку")).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Прийняти"})).toBeNull();
    });
    it("lets the reviewer pick another waiting answer from the queue", async () => {
        api.queue.mockResolvedValue(page(item(1, "First"), item(2, "Second")));
        mount();
        await screen.findByText("answer of First");
        fireEvent.click(screen.getByRole("button", {name: /Second/}));
        expect(await screen.findByRole("heading", {level: 2, name: "Second"})).toBeTruthy();
    });
});
