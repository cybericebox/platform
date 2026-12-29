import type {AnalyticsReport} from "@/api/manageAnalyticsReport";
import {difficultyOrder} from "../tasks/tasksModel";

// What «Звіт» says about the numbers of the server, pure.
type Task = AnalyticsReport["Tasks"][number];

export const median = (values: number[]) => values.length ? [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] : null;

/** The share of solves of everything the teams could have solved in these tasks. */
const share = (tasks: Task[], teams: number) => tasks.length && teams ? tasks.reduce((sum, task) => sum + task.Solved, 0) / (tasks.length * teams) : 0;

export function moduleShares(report: AnalyticsReport) {
    const modules = new Map<string, Task[]>();
    for (const task of report.Tasks) modules.set(task.ModuleID, [...modules.get(task.ModuleID) ?? [], task]);
    return [...modules.values()].map(tasks => ({id: tasks[0].ModuleID, name: tasks[0].ModuleName, share: share(tasks, report.Teams.length), first: tasks.filter(task => task.FirstAt).sort((a, b) => Date.parse(a.FirstAt!) - Date.parse(b.FirstAt!))[0]}))
        .sort((a, b) => b.share - a.share);
}

export function difficultyShares(report: AnalyticsReport) {
    return difficultyOrder.map(level => {
        const tasks = report.Tasks.filter(task => task.Difficulty === level);
        return {level, tasks: tasks.length, share: share(tasks, report.Teams.length), seconds: median(tasks.flatMap(task => task.MedianSeconds === null ? [] : [task.MedianSeconds]))};
    }).filter(row => row.tasks > 0);
}

export function hardness(report: AnalyticsReport) {
    const solved = report.Tasks.filter(task => task.Solved > 0);
    return {
        hardest: [...solved].sort((a, b) => a.Solved - b.Solved || b.Points - a.Points).slice(0, 3),
        easiest: [...solved].sort((a, b) => b.Solved - a.Solved || a.Points - b.Points).slice(0, 3),
        unsolved: report.Tasks.filter(task => task.Solved === 0),
    };
}

export function solveTimes(report: AnalyticsReport) {
    const timed = report.Tasks.filter(task => task.MedianSeconds !== null).sort((a, b) => b.MedianSeconds! - a.MedianSeconds!);
    return {longest: timed.slice(0, 5), fastest: timed.slice(-5).reverse()};
}

/** How many tasks each team solved first, the most first. */
export function firstSolvers(report: AnalyticsReport) {
    const counts = new Map<string, number>();
    for (const task of report.Tasks) if (task.FirstTeam) counts.set(task.FirstTeam, (counts.get(task.FirstTeam) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, tasks]) => ({name, tasks}));
}

export const peakBucket = (report: AnalyticsReport) => report.Buckets.reduce<AnalyticsReport["Buckets"][number] | null>((peak, bucket) => !peak || bucket.Solves > peak.Solves ? bucket : peak, null);
