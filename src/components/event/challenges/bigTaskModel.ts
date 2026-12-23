import type {BigTaskInfo, OwnChallenge, SnapshotPlaceholder} from "@/api/participantChallenges";
import {descriptionValues} from "./descriptionValues";
import {richTextHasContent, richTextPlainText} from "@/components/event/content/richTextState";
import {t} from "@/i18n/t";
import {formatClock, isTheory} from "./challengeBoardModel";

// What keeps a closed big task closed, in the words of the list: the one thing that opens it.
export type BigTaskLock =
    | {kind: "time"; at: string}
    | {kind: "after"; names: string[]}
    | {kind: "button" | "confirmation" | "part" | "other"};

export type BigTask = {
    key: string; title: string; story: unknown; storyPlaceholders?: SnapshotPlaceholder[]; coverURL: string | null; files: BigTaskInfo["Files"]; challenges: OwnChallenge[];
    solved: number; total: number; percent: number; finished: boolean;
    closesAt: string | null; lock: BigTaskLock | null;
    // Its time is gone: it stays on the board to be read, no answers are taken.
    over: boolean;
};

const isSolved = (challenge: OwnChallenge) => !!challenge.SolvedAt;

function lockOf(info: BigTaskInfo): BigTaskLock | null {
    if (info.State !== "closed") return null;
    if (info.Reason === "time" && info.OpensAt) return {kind: "time", at: info.OpensAt};
    if (info.Reason === "dependency" && info.After.length) return {kind: "after", names: info.After.map(other => other.Name)};
    if (info.Reason === "button" || info.Reason === "confirmation" || info.Reason === "part") return {kind: info.Reason};
    return {kind: "other"};
}

function progress(all: OwnChallenge[], info?: BigTaskInfo) {
    // Theory is read, not solved: it is not in «N of M».
    const questions = all.filter(challenge => !isTheory(challenge));
    const solved = info ? info.Solved : questions.filter(isSolved).length;
    const total = info?.Total ?? questions.length;
    const percent = total > 0 ? Math.round(solved / total * 100) : 0;
    return {solved, total, percent, finished: total > 0 && solved >= total};
}

// The board names its big tasks (BigTasks, in the order of the screen); every question carries its EventExerciseID.
// A board without them (the organizers' boards) is grouped by the exercise of the questions, the old group naming it.
export function buildBigTasks(challenges: OwnChallenge[], bigTasks: BigTaskInfo[] = []): BigTask[] {
    const questionsOf = (key: string) => challenges.filter(challenge => challenge.EventExerciseID === key)
        .sort((a, b) => a.Order - b.Order || a.Snapshot.name.localeCompare(b.Snapshot.name, "uk"));
    if (bigTasks.length) {
        return bigTasks.map(info => {
            const questions = questionsOf(info.ID);
            return {
                key: info.ID, title: info.Name, story: info.Story, storyPlaceholders: info.StoryPlaceholders, coverURL: info.CoverURL, files: info.Files, challenges: questions,
                ...progress(questions, info), closesAt: info.ClosesAt, lock: lockOf(info), over: info.State === "over",
            };
        });
    }
    const keys = new Map<string, OwnChallenge[]>();
    for (const challenge of challenges) {
        const key = challenge.EventExerciseID ?? challenge.GroupID ?? challenge.EventChallengeID;
        keys.set(key, [...(keys.get(key) ?? []), challenge]);
    }
    return Array.from(keys, ([key, list]): BigTask => {
        const questions = [...list].sort((a, b) => a.Order - b.Order || a.Snapshot.name.localeCompare(b.Snapshot.name, "uk"));
        const first = questions[0];
        return {
            key, title: first.GroupName || (questions.length === 1 ? first.Snapshot.name : t("challenges.otherGroup")), story: null, coverURL: null, files: [], challenges: questions,
            ...progress(questions), closesAt: null, lock: null, over: false,
        };
    }).sort((a, b) => (a.challenges[0].GroupOrder - b.challenges[0].GroupOrder) || a.title.localeCompare(b.title, "uk"));
}

// «до 17:00» only when the task closes at another time than the event does.
export function closingLabel(task: Pick<BigTask, "closesAt">, eventFinish: string | null): string {
    if (!task.closesAt) return "";
    if (eventFinish && Math.abs(Date.parse(task.closesAt) - Date.parse(eventFinish)) < 60_000) return "";
    return t("challenges.big.until", {time: formatClock(task.closesAt)});
}

export function lockLabel(lock: BigTaskLock): string {
    if (lock.kind === "time") return t("challenges.big.opensAt", {time: formatClock(lock.at)});
    if (lock.kind === "after") return t("challenges.big.opensAfter", {names: lock.names.map(name => `«${name}»`).join(", ")});
    if (lock.kind === "other") return "";
    return t(`challenges.big.opens.${lock.kind}`);
}

// The task of the module whose machines the intro shows: the stand belongs to the module, so any open one speaks for it.
export const labChallenge = (task: Pick<BigTask, "challenges">) => task.challenges.find(challenge => challenge.Infrastructure && !challenge.Locked) ?? null;

// The first screen of a module exists when it has something to say before the tasks: a legend, files or a stand.
export const hasIntro = (task: Pick<BigTask, "story" | "files" | "challenges">) => richTextHasContent(task.story) || task.files.length > 0 || !!labChallenge(task);

export function storyLine(task: Pick<BigTask, "story" | "storyPlaceholders">): string {
    // The list has no lab: a value reads as one that is not there yet.
    return task.story ? richTextPlainText(task.story, descriptionValues(task.storyPlaceholders ?? [], undefined).variables) : "";
}
