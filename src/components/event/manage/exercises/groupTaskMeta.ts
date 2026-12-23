import type {ManageScoring} from "@/api/manage";
import type {EventBoardChallenge} from "@/api/manageChallenges";
import {t, tPlural} from "@/i18n/t";
import {isUnscoredKind, taskKind} from "./taskRowModel";

const difficulties = new Set(["elementary", "trivial", "easy", "medium", "hard", "insane"]);

type GroupTask = Pick<EventBoardChallenge, "Points" | "ScoringOverride" | "Snapshot">;

// The difficulty of a task in the group order, the same label as the rest of the panel; nothing when unknown.
export function groupTaskDifficulty(task: GroupTask): string {
    const difficulty = task.Snapshot.difficulty ?? "";
    return difficulties.has(difficulty) ? t(`manage.exercises.difficulty.${difficulty}`) : "";
}

// What a team scores for the task: its points (“150 points”), or “dynamic 500, minimum 20%” for a flag task under its
// own or the event's dynamic scoring. Nothing for theory, and until the event scoring is known.
export function groupTaskPoints(task: GroupTask, scoring: ManageScoring | undefined): string {
    const kind = taskKind(task);
    if (kind === "theory") return "";
    if (isUnscoredKind(kind)) return t("challenges.points.none");
    if (!scoring) return "";
    const own = !scoring.ForceEventScoring ? task.ScoringOverride : null;
    const profile = own ?? (scoring.Mode !== 0 ? scoring : null);
    if (kind === "flag" && profile && profile.Mode !== 0) return t("manage.challenges.groups.pointsDynamic", {max: task.Points, min: profile.MinPercent});
    return tPlural("manage.challenges.groups.points", task.Points);
}
