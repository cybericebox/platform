// @vitest-environment jsdom
import {afterEach, describe, expect, it} from "vitest";
import {cleanup, render, screen, within} from "@testing-library/react";
import type {EventBoardChallenge, EventExerciseAttachment} from "@/api/manageChallenges";
import {t, tPlural} from "@/i18n/t";
import {TaskStatsSummary} from "./TaskStatsSummary";

afterEach(cleanup);

const challenge = (id: string, patch: Partial<EventBoardChallenge> = {}) => ({
    ID: id, TaskID: id, PrerequisiteIDs: [], Order: 0, Points: 100, PointsManual: false, ScoringOverride: null,
    HintsEnabled: true, Published: true, MaxFlagAttempts: null, Snapshot: {name: id, difficulty: "easy", placeholders: []}, Hints: [], ...patch,
}) as EventBoardChallenge;
const attachment = (patch: Partial<EventExerciseAttachment> = {}) => ({ID: "a", Infrastructure: false, StageID: null, Tags: ["web"], OpenMode: 0, ShownAt: "2026-01-01T00:00:00Z", ...patch}) as EventExerciseAttachment;

describe("TaskStatsSummary", () => {
    it("renders nothing without sets", () => {
        const {container} = render(<TaskStatsSummary sets={[]} stages={[]} />);
        expect(container.innerHTML).toBe("");
    });

    it("shows no categories while the list view is chosen", () => {
        render(<TaskStatsSummary sets={[{attachment: attachment(), challenges: [challenge("c1")]}]} stages={[]} categories={false} />);
        expect(screen.getByRole("group", {name: t("manage.exercises.stats.byDifficulty")})).toBeTruthy();
        expect(screen.queryByRole("group", {name: t("manage.exercises.stats.byCategory")})).toBeNull();
    });

    it("shows the tiles and the chip rows; the infrastructure tile only when some task has it", () => {
        const sets = [{attachment: attachment(), challenges: [challenge("c1"), challenge("c2", {Published: false, Snapshot: {name: "c2", placeholders: []}})]}];
        const {rerender} = render(<TaskStatsSummary sets={sets} stages={[]} />);
        const grid = screen.getByRole("region", {name: t("manage.exercises.stats.label")});
        expect(within(grid).getByText(t("manage.exercises.stats.tasks"))).toBeTruthy();
        expect(within(grid).getByText(t("manage.exercises.stats.tasksNote", {sets: tPlural("manage.exercises.stats.sets", 1), published: 1, hidden: 1}))).toBeTruthy();
        expect(within(grid).getByText(t("manage.exercises.stats.maxPointsNote", {points: 100}))).toBeTruthy();
        expect(within(grid).queryByText(t("manage.exercises.stats.infrastructure"))).toBeNull();
        const difficulty = screen.getByRole("group", {name: t("manage.exercises.stats.byDifficulty")});
        expect(within(difficulty).getByText(t("manage.exercises.stats.chip", {name: t("manage.exercises.difficulty.easy"), count: 1}))).toBeTruthy();
        expect(within(difficulty).getByText(t("manage.exercises.stats.chip", {name: t("manage.exercises.stats.difficultyNone"), count: 1}))).toBeTruthy();
        const categories = screen.getByRole("group", {name: t("manage.exercises.stats.byCategory")});
        expect(within(categories).getByText(t("manage.exercises.stats.chip", {name: "web", count: 2}))).toBeTruthy();
        // Stages only when the event has them.
        expect(screen.queryByRole("group", {name: t("manage.exercises.stats.byStage")})).toBeNull();

        rerender(<TaskStatsSummary sets={[{attachment: attachment({Infrastructure: true, StageID: "s1"}), challenges: [challenge("c1")]}]}
            stages={[{ID: "s1", Name: "Перший етап"} as never]} />);
        expect(screen.getByText(t("manage.exercises.stats.infrastructure"))).toBeTruthy();
        expect(within(screen.getByRole("group", {name: t("manage.exercises.stats.byStage")})).getByText(t("manage.exercises.stats.chip", {name: "Перший етап", count: 1}))).toBeTruthy();
    });
});
