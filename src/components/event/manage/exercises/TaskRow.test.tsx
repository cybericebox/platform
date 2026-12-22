// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import type {EventBoardChallenge, EventExerciseAttachment} from "@/api/manageChallenges";
import type {ManageLifecycle, ManageScoring} from "@/api/manage";
import {TaskRow} from "./TaskRow";

const api = vi.hoisted(() => ({update: vi.fn(async () => undefined)}));
vi.mock("@/api/manageChallenges", async original => ({...(await original() as object), updateEventBoardChallenge: api.update}));

vi.mock("@/components/event/manage/corrections/QuestionCorrectionDialog", () => ({QuestionCorrectionDialog: ({eventID, challengeID, challengeName, onClose}: {eventID: string; challengeID: string; challengeName: string; onClose: () => void}) =>
    <div role="dialog">{eventID} {challengeID} {challengeName}<button type="button" onClick={onClose}>close</button></div>}));

afterEach(cleanup);
beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {this.setAttribute("open", "");};
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {this.removeAttribute("open");};
});

const challenge = {
    ID: "01900000-0000-7000-8000-0000000000c1", TaskID: "01900000-0000-7000-8000-0000000000t1", GroupID: null, PrerequisiteIDs: [],
    Order: 0, BoardOrder: null, Points: 150, PointsManual: false, ScoringOverride: null, HintsEnabled: true, MaxFlagAttempts: null, Published: true,
    Snapshot: {name: "SQL injection", description: {root: {type: "root", children: [{type: "paragraph", children: [{type: "text", text: "Знайдіть прапор у формі входу"}]}]}}, placeholders: []},
    Hints: [{ID: "01900000-0000-7000-8000-0000000000h1", Text: "Подивіться на запит", Level: "nudge", Cost: 20, Overridden: true}],
} as EventBoardChallenge;
const attachment = {ID: "01900000-0000-7000-8000-0000000000a1", Infrastructure: false} as EventExerciseAttachment;
const scoring = {Mode: 0, MinPercent: 20, FloorAtPercent: 50, ForceEventScoring: false, PointsByDifficulty: {elementary: 50, trivial: 75, easy: 100, medium: 200, hard: 300, insane: 500}, UpdatedAt: ""} as ManageScoring;
const lifecycle = {JoinPolicy: 0, FinishAt: null} as unknown as ManageLifecycle;

function renderRow(patch: Partial<ManageScoring> = {}, hintsDisabled = false, extra: {eventAttempts?: number | null; onMaxAttempts?: (challengeID: string, limit: number | null) => void; maxFlagAttempts?: number | null} = {}) {
    render(<ul><TaskRow eventID="e" attachment={attachment} challenge={{...challenge, MaxFlagAttempts: extra.maxFlagAttempts ?? null}} scoring={{...scoring, ...patch}} lifecycle={lifecycle} hintsDisabled={hintsDisabled} stand="notReady"
        canManage eventAttempts={extra.eventAttempts ?? null} eventChoiceAttempts={1} onSaved={vi.fn(async () => undefined)} onHintsEnabled={vi.fn()} onMaxAttempts={extra.onMaxAttempts ?? vi.fn()} /></ul>);
}

describe("TaskRow", () => {
    it("shows name, first description line and badges; the only action is to correct the question", () => {
        renderRow();
        const row = screen.getByRole("button", {expanded: false}).closest(".event-task__row")!;
        expect(row.textContent).toContain("SQL injection");
        expect(row.textContent).toContain("Знайдіть прапор у формі входу");
        // Visibility is per set: no per-task “Shown” badge.
        expect(row.textContent).not.toContain("Показано");
        expect(row.textContent).toContain("Підказок: 1. Учасники їх бачать.");
        expect(row.querySelector(".event-task__hints.is-hidden")).toBeNull();
        expect(row.textContent).toContain("Стенд не готовий");
        expect(within(row as HTMLElement).getAllByRole("button").map(button => button.getAttribute("aria-label"))).toEqual(["Розгорнути підзавдання SQL injection", "Виправити питання «SQL injection»"]);
    });

    it("expands into scoring, hints and attempts only", () => {
        renderRow();
        fireEvent.click(screen.getByRole("button", {expanded: false}));
        expect(screen.getAllByRole("heading", {level: 4}).map(heading => heading.textContent)).toEqual(["Оцінювання", "Підказки", "Спроби"]);
        expect(screen.getByText("Статичне · 150 балів")).toBeTruthy();
        expect(screen.getByText("Підказка 1")).toBeTruthy();
        expect((screen.getByLabelText(/Вартість підказки 1/) as HTMLInputElement).value).toBe("20");
        expect(screen.queryByRole("switch", {name: "Показувати учасникам"})).toBeNull();
        expect(screen.queryByRole("button", {name: /Прибрати|Редагувати/})).toBeNull();
    });

    it("marks points set by hand and gives the task back to the table", async () => {
        render(<ul><TaskRow eventID="e" attachment={attachment} challenge={{...challenge, PointsManual: true}} scoring={scoring} lifecycle={lifecycle} hintsDisabled={false} stand={null}
            canManage eventAttempts={null} eventChoiceAttempts={1} onSaved={vi.fn(async () => undefined)} onHintsEnabled={vi.fn()} onMaxAttempts={vi.fn()} /></ul>);
        expect(screen.getByText("Бали вручну")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", {expanded: false}));
        fireEvent.click(screen.getByRole("button", {name: "Взяти з таблиці"}));
        await waitFor(() => expect(api.update).toHaveBeenCalledWith("e", attachment.ID, challenge.ID, expect.objectContaining({PointsFromTable: true})));
    });

    it("locks task scoring when the event scoring applies to all tasks", () => {
        renderRow({ForceEventScoring: true});
        fireEvent.click(screen.getByRole("button", {expanded: false}));
        expect(screen.getByText(/Діє оцінювання заходу/)).toBeTruthy();
        expect((screen.getByRole("button", {name: "Оцінювання підзавдання SQL injection"}) as HTMLButtonElement).disabled).toBe(true);
    });

    it("mutes the hint indicator when the event disables hints for all tasks", () => {
        renderRow({}, true);
        const row = screen.getByRole("button", {expanded: false}).closest(".event-task__row")!;
        expect(row.querySelector(".event-task__hints.is-hidden")).toBeTruthy();
        expect(row.textContent).toContain("Вимкнути підказки для всіх завдань");
        fireEvent.click(screen.getByRole("button", {expanded: false}));
        expect(screen.getByText("Зараз підказки вимкнено для всіх завдань у налаштуваннях.")).toBeTruthy();
    });

    it("marks own scoring fields required and blocks saving with inline errors", () => {
        renderRow();
        fireEvent.click(screen.getByRole("button", {expanded: false}));
        const kind = screen.getByRole("button", {name: "Оцінювання підзавдання SQL injection"});
        expect(kind.closest(".event-manage-field")?.querySelector(".event-field-required")).toBeNull();
        // Radix menus open on pointerdown; pick “Static”.
        fireEvent.pointerDown(kind, {button: 0, ctrlKey: false});
        fireEvent.click(screen.getByRole("menuitemradio", {name: "Статичне"}));
        const points = screen.getByRole("spinbutton", {name: /Бали за підзавдання/});
        expect(points.closest(".event-manage-field")?.querySelector(".event-field-required")).toBeTruthy();
        fireEvent.change(points, {target: {value: ""}});
        expect(screen.getByText("Укажіть бали за підзавдання: ціле число від 1 до 999.")).toBeTruthy();
        expect((screen.getByRole("button", {name: "Зберегти"}) as HTMLButtonElement).disabled).toBe(true);
    });

    describe("attempt limit of the task", () => {
        const field = () => screen.getByRole("spinbutton", {name: "Максимум невдалих спроб для цього підзавдання"}) as HTMLInputElement;

        it("shows the event value as the placeholder and the own value when set", () => {
            renderRow({}, false, {eventAttempts: 5});
            fireEvent.click(screen.getByRole("button", {expanded: false}));
            expect(field().value).toBe("");
            expect(field().placeholder).toBe("Як у заході: 5");
        });

        it("saves a typed value on blur at once and never disables the field", () => {
            const save = vi.fn();
            renderRow({}, false, {onMaxAttempts: save});
            fireEvent.click(screen.getByRole("button", {expanded: false}));
            fireEvent.change(field(), {target: {value: "3"}});
            fireEvent.blur(field());
            expect(save).toHaveBeenCalledWith(challenge.ID, 3);
            expect(field().disabled).toBe(false);
        });

        it("clears the override with an empty field and refuses invalid numbers", () => {
            const save = vi.fn();
            renderRow({}, false, {onMaxAttempts: save, maxFlagAttempts: 4});
            fireEvent.click(screen.getByRole("button", {expanded: false}));
            expect(field().value).toBe("4");
            fireEvent.change(field(), {target: {value: "0"}});
            fireEvent.blur(field());
            expect(save).not.toHaveBeenCalled();
            expect(screen.getByRole("alert").textContent).toContain("від 1 до 1000");
            fireEvent.change(field(), {target: {value: ""}});
            fireEvent.keyDown(field(), {key: "Enter"});
            expect(save).toHaveBeenCalledWith(challenge.ID, null);
        });

        it("does not save an unchanged value", () => {
            const save = vi.fn();
            renderRow({}, false, {onMaxAttempts: save, maxFlagAttempts: 4});
            fireEvent.click(screen.getByRole("button", {expanded: false}));
            fireEvent.change(field(), {target: {value: "4"}});
            fireEvent.blur(field());
            expect(save).not.toHaveBeenCalled();
        });
    });
});

it("does not offer scoring Save when static points have the same numeric value", () => {
    render(<ul><TaskRow eventID="e" attachment={attachment} challenge={{...challenge, ScoringOverride: {Mode: 0, MinPercent: 20, FloorAtPercent: 0}}} scoring={scoring} lifecycle={lifecycle} hintsDisabled={false} stand="notReady" canManage eventAttempts={null} eventChoiceAttempts={1} onSaved={vi.fn(async () => undefined)} onHintsEnabled={vi.fn()} onMaxAttempts={vi.fn()} /></ul>);
    fireEvent.click(screen.getByRole("button", {expanded: false}));
    fireEvent.change(screen.getByRole("spinbutton", {name: /Бали за підзавдання/}), {target: {value: "150.0"}});
    expect(screen.getByRole("button", {name: "Зберегти"})).toHaveProperty("disabled", true);
});

it("opens nothing on a theory task and takes the choice limit for a choice one", () => {
    const row = (snapshot: object) => render(<ul><TaskRow eventID="e" attachment={attachment} challenge={{...challenge, Snapshot: {...challenge.Snapshot, ...snapshot}}} scoring={scoring} lifecycle={lifecycle} hintsDisabled={false} stand={null}
        canManage eventAttempts={7} eventChoiceAttempts={1} onSaved={vi.fn(async () => undefined)} onHintsEnabled={vi.fn()} onMaxAttempts={vi.fn()} /></ul>);
    const theory = row({kind: "theory"});
    expect(screen.queryAllByRole("button")).toEqual([]);
    theory.unmount();
    row({answer: {type: "one"}});
    fireEvent.click(screen.getByRole("button", {expanded: false}));
    expect(screen.getByRole("spinbutton", {name: /для цього підзавдання/}).getAttribute("placeholder")).toBe("Як у заході: 1");
});

it("asks before changing the points of a started event, by hand and from the table", async () => {
    render(<ul><TaskRow eventID="e" attachment={attachment} challenge={{...challenge, PointsManual: true}} scoring={scoring} lifecycle={{...lifecycle, Status: "started"}} hintsDisabled={false} stand={null}
        canManage eventAttempts={null} eventChoiceAttempts={1} onSaved={vi.fn(async () => undefined)} onHintsEnabled={vi.fn()} onMaxAttempts={vi.fn()} /></ul>);
    api.update.mockClear();
    fireEvent.click(screen.getByRole("button", {expanded: false}));
    fireEvent.change(screen.getByRole("spinbutton", {name: /Бали за підзавдання/}), {target: {value: "175"}});
    fireEvent.click(screen.getByRole("button", {name: "Зберегти"}));
    expect(api.update).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("alertdialog", {name: "Змінити оцінювання?"})).getByRole("button", {name: "Змінити"}));
    await waitFor(() => expect(api.update).toHaveBeenCalledWith("e", attachment.ID, challenge.ID, expect.objectContaining({Points: 175})));
    api.update.mockClear();
    fireEvent.click(screen.getByRole("button", {name: "Взяти з таблиці"}));
    expect(api.update).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", {name: "Змінити"}));
    await waitFor(() => expect(api.update).toHaveBeenCalledWith("e", attachment.ID, challenge.ID, expect.objectContaining({PointsFromTable: true})));
});

it("keeps legacy task points visible and blocks values over 999 with a field error", () => {
    render(<ul><TaskRow eventID="e" attachment={attachment} challenge={{...challenge, Points: 1200, ScoringOverride: {Mode: 0, MinPercent: 20, FloorAtPercent: 0}}} scoring={scoring} lifecycle={lifecycle} hintsDisabled={false} stand="notReady" canManage eventAttempts={null} eventChoiceAttempts={1} onSaved={vi.fn(async () => undefined)} onHintsEnabled={vi.fn()} onMaxAttempts={vi.fn()} /></ul>);
    fireEvent.click(screen.getByRole("button", {expanded: false}));
    const field = screen.getByRole("spinbutton", {name: /Бали за підзавдання/}) as HTMLInputElement;
    expect(field.value).toBe("1200"); expect(field.max).toBe("999");
    fireEvent.change(field, {target: {value: "1000"}});
    expect(field.value).toBe("1000"); expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(field.getAttribute("aria-describedby")!)?.textContent).toContain("від 1 до 999");
    expect(screen.getByRole("button", {name: "Зберегти"})).toHaveProperty("disabled", true);
    fireEvent.change(field, {target: {value: "999"}});
    expect(field.getAttribute("aria-invalid")).toBe("false");
    expect(screen.getByRole("button", {name: "Зберегти"})).toHaveProperty("disabled", false);
});

describe("correcting a question from the card of the task", () => {
    it("opens the correction of exactly this question and keeps the row closed", () => {
        renderRow();
        expect(screen.queryByRole("dialog")).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: "Виправити питання «SQL injection»"}));
        expect(screen.getByRole("dialog").textContent).toContain(`e ${challenge.ID} SQL injection`);
        expect(screen.getByRole("button", {name: /Розгорнути/}).getAttribute("aria-expanded")).toBe("false");
        fireEvent.click(screen.getByRole("button", {name: "close"}));
        expect(screen.queryByRole("dialog")).toBeNull();
    });
});
