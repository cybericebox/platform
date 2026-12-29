// @vitest-environment jsdom
import {afterEach, describe, expect, it} from "vitest";
import {cleanup, render, screen, within} from "@testing-library/react";
import type {EventBoardChallenge} from "@/api/manageChallenges";
import type {ManageScoring} from "@/api/manage";
import {SubtaskCount} from "./CatalogStats";
import {InfrastructureIcon} from "./InfrastructureIcon";
import {ScoringPopover, StandSign, scoringBadge} from "./SetCardPopovers";

afterEach(cleanup);
const scoring = (extra: Partial<ManageScoring> = {}): ManageScoring => ({Mode: 1, MinPercent: 20, FloorAtPercent: 20, ForceEventScoring: false, PointsByDifficulty: {elementary: 50, easy: 100, medium: 200, hard: 300, expert: 500}, UpdatedAt: "", ...extra});
const task = (name: string, extra: Partial<EventBoardChallenge> = {}) => ({ID: name, Points: 300, ScoringOverride: null, Snapshot: {name, placeholders: []}, ...extra}) as unknown as EventBoardChallenge;

describe("the infrastructure and stand marks", () => {
    it("is the catalog's three-node icon in every app", () => {
        const {container} = render(<InfrastructureIcon interactive={false} />);
        expect(container.querySelector("svg.lucide-network")).not.toBeNull();
        expect(container.querySelector("svg.lucide-server")).toBeNull();
    });

    it("marks a module's stand with the stand sign, saying its state", () => {
        const {container} = render(<StandSign ready="notReady" />);
        expect(screen.getByRole("img", {name: "Стенд не готовий"})).toBeTruthy();
        expect(container.querySelector("svg.lucide-server")).not.toBeNull();
    });
});

describe("the subtask count", () => {
    it.each([[1, "1 завдання"], [3, "3 завдання"], [5, "5 завдань"], [21, "21 завдання"]])("names the count (%i) and still opens the names", (count, label) => {
        render(<SubtaskCount count={count} names={["Перше"]} labelled />);
        const trigger = screen.getByRole("button", {name: `Завдання: ${count}. Показати назви`});
        expect(trigger.textContent).toBe(label);
        const panel = document.getElementById(trigger.getAttribute("popovertarget")!)!;
        expect(within(panel).getByText("Перше")).toBeTruthy();
    });
});

describe("the scoring badge", () => {
    it("reads 'Same as the event' and opens the event's dynamic range and decay", () => {
        const tasks = [task("A"), task("B")];
        expect(scoringBadge(tasks, scoring())).toBe("Як у заходу");
        render(<ScoringPopover tasks={tasks} scoring={scoring()} />);
        const trigger = screen.getByRole("button", {name: "Оцінювання: Як у заходу. Показати подробиці"});
        const panel = document.getElementById(trigger.getAttribute("popovertarget")!)!;
        expect(panel.textContent).toContain("Динамічне · мінімум 20%");
        expect(panel.textContent).toContain("За кількістю розвʼязань");
    });

    it("lists the tasks' own scoring, static with its points", () => {
        const tasks = [task("A", {ScoringOverride: {Mode: 0, MinPercent: 20, FloorAtPercent: 0}, Points: 250}), task("B", {ScoringOverride: {Mode: 3, MinPercent: 20, FloorAtPercent: 0}})];
        expect(scoringBadge(tasks, scoring())).toBe("Власне оцінювання");
        render(<ScoringPopover tasks={tasks} scoring={scoring({Mode: 0, PointsByDifficulty: {elementary: 50, easy: 100, medium: 200, hard: 300, expert: 500}})} />);
        const panel = document.getElementById(screen.getByRole("button").getAttribute("popovertarget")!)!;
        expect(panel.textContent).toContain("Статичне · бали за складністю");
        expect(panel.textContent).toContain("«A»: Статичне · 250 балів");
        expect(panel.textContent).toContain("«B»: Динамічне · 300 балів, мінімум 20%");
        expect(panel.textContent).toContain("За часом розвʼязання");
    });

    it("says the event's scoring is forced, whatever the tasks set", () => {
        const tasks = [task("A", {ScoringOverride: {Mode: 0, MinPercent: 20, FloorAtPercent: 0}})];
        expect(scoringBadge(tasks, scoring({ForceEventScoring: true}))).toBe("Як у заходу");
        render(<ScoringPopover tasks={tasks} scoring={scoring({ForceEventScoring: true})} />);
        const panel = document.getElementById(screen.getByRole("button").getAttribute("popovertarget")!)!;
        expect(panel.textContent).toContain("Для всіх завдань діє оцінювання заходу");
        expect(panel.textContent).not.toContain("«A»");
    });
});
