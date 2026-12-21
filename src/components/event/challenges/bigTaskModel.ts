import type {OwnChallenge} from "@/api/participantChallenges";
import {richTextPlainText} from "@/components/event/content/richTextState";
import {t} from "@/i18n/t";
import {formatClock} from "./challengeBoardModel";

// What keeps a closed big task closed, in the words of the list: the one thing that opens it.
export type BigTaskLock =
    | {kind: "time"; at: string}
    | {kind: "after"; names: string[]}
    | {kind: "other"};

export type BigTask = {
    key: string; title: string; story: unknown; coverURL: string | null; order: number; challenges: OwnChallenge[];
    solved: number; total: number; percent: number; finished: boolean;
    opensAt: string | null; closesAt: string | null; after: string[]; lock: BigTaskLock | null;
};

// A big task is an exercise; a question of it is a task. Until the board names the exercise of every question, the
// legacy group (and a lone question) stands in for it.
function keyOf(challenge: OwnChallenge): string {
    return challenge.EventExerciseID ?? challenge.GroupID ?? challenge.EventChallengeID;
}

const isSolved = (challenge: OwnChallenge) => !!challenge.SolvedAt || challenge.Practice;

export function buildBigTasks(challenges: OwnChallenge[], now = Date.now()): BigTask[] {
    const byKey = new Map<string, OwnChallenge[]>();
    for (const challenge of challenges) {
        const key = keyOf(challenge);
        byKey.set(key, [...(byKey.get(key) ?? []), challenge]);
    }
    const tasks = Array.from(byKey, ([key, list]): BigTask => {
        const questions = [...list].sort((a, b) => a.Order - b.Order || a.Snapshot.name.localeCompare(b.Snapshot.name, "uk"));
        const first = questions[0];
        const solved = questions.filter(isSolved).length;
        const named = first.ExerciseName || (first.EventExerciseID || first.GroupID ? first.GroupName : "") || (questions.length === 1 ? first.Snapshot.name : "");
        return {
            key, title: named || t("challenges.otherGroup"), story: first.Narrative?.Story ?? null, coverURL: first.Narrative?.CoverURL ?? null,
            order: first.SortOrder ?? first.GroupOrder, challenges: questions,
            solved, total: questions.length, percent: Math.round(solved / questions.length * 100), finished: solved === questions.length,
            opensAt: first.OpenAt, closesAt: first.CloseAt, after: first.After, lock: null,
        };
    }).sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, "uk"));
    const byID = new Map(tasks.map(task => [task.key, task]));
    for (const task of tasks) {
        const locked = task.challenges.every(challenge => challenge.Locked && !isSolved(challenge)) && !task.challenges.every(challenge => challenge.Closed);
        if (!locked) continue;
        const waiting = task.after.map(id => byID.get(id)).filter((other): other is BigTask => !!other && !other.finished);
        task.lock = task.opensAt && Date.parse(task.opensAt) > now ? {kind: "time", at: task.opensAt}
            : waiting.length ? {kind: "after", names: waiting.map(other => other.title)}
            : {kind: "other"};
    }
    return tasks;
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
    return "";
}

export function storyLine(task: Pick<BigTask, "story">): string {
    return task.story ? richTextPlainText(task.story) : "";
}
