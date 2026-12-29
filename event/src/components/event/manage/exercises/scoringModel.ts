import type {ManageLifecycle} from "@/api/manage";
import type {ManageStage} from "@/api/manageStages";
import {t} from "@/i18n/t";

// Mode 0 is static; 1–3 are the dynamic decays (by solves, by solve order, by time).
export const MAX_TASK_POINTS = 999;

export type ScoringMode = 0 | 1 | 2 | 3;
export type DynamicProfile = {Mode: ScoringMode; MinPercent: number; FloorAtPercent: number};
// A new dynamic scoring of a task.
export const DEFAULT_PROFILE: DynamicProfile = {Mode: 1, MinPercent: 20, FloorAtPercent: 50};

export const decayOptions = () => ([1, 2, 3] as const).map(mode => ({value: String(mode), label: t(`manage.challenges.scoring.decay.${mode}`)}));

// Why a dynamic decay cannot run with the event's lifecycle and parts ("" = it can). Time decay runs to the end of the
// last part: the end of the event itself (`FinishAt` may be the day it closes) does not stand in for it.
export function decayProblem(mode: number, lifecycle: Pick<ManageLifecycle, "JoinPolicy" | "FinishAt"> | undefined, parts: Pick<ManageStage, "ClosesAt">[] = []): string {
    if ((mode === 1 || mode === 2) && lifecycle?.JoinPolicy !== 0) return t("manage.scoring.needsJoinClose");
    if (mode === 3 && (!lifecycle?.FinishAt || parts.length > 0 && !parts[parts.length - 1].ClosesAt)) return t("manage.scoring.needsPartEnd");
    return "";
}

// An empty or partial number reads as NaN, which the validation reports.
export const numberOf = (value: string) => value.trim() === "" ? Number.NaN : Number(value);

export type DynamicErrors = {min: string; floor: string};

const whole = (value: number, from: number, to: number) => Number.isInteger(value) && value >= from && value <= to;

// Per-field errors of a dynamic profile ("" = fine): the minimum is 0–100 percent of the task's points, the threshold
// 1–100 (time decay has no threshold).
export function dynamicErrors(profile: DynamicProfile): DynamicErrors {
    const {Mode, MinPercent, FloorAtPercent} = profile;
    const min = whole(MinPercent, 0, 100) ? "" : t("manage.challenges.scoring.minPercentInvalid");
    const floor = Mode === 3 || whole(FloorAtPercent, 1, 100) ? "" : t("manage.challenges.scoring.floorInvalid");
    return {min, floor};
}

export function dynamicValid(profile: DynamicProfile): boolean {
    if (profile.Mode === 0) return true;
    const errors = dynamicErrors(profile);
    return !errors.min && !errors.floor;
}

export function staticPointsValid(value: string, required: boolean): boolean {
    const raw = value.trim();
    if (raw === "") return !required;
    const points = Number(raw);
    return Number.isInteger(points) && points > 0 && points <= MAX_TASK_POINTS;
}

// “Static · 100 points” / “Dynamic · 500 points, minimum 20%”.
export function scoringSummary(profile: DynamicProfile, points: number): string {
    if (profile.Mode !== 0) return t("manage.challenges.scoring.summaryDynamic", {max: points, min: profile.MinPercent});
    return t("manage.challenges.scoring.summaryStatic", {points});
}
