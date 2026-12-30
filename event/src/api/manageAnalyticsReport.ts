import {z} from "zod";
import {manageApiError} from "@/api/manage";
import {analyticsRequest} from "@/api/manageAnalytics";
import {requireApiOrigin} from "@/utils/origins";

// «Звіт»: GET .../manage/analytics/report answers while the event runs too; the three files are made by
// POST .../report/files after the finish, and the password travels only in the body.

const count = z.number().int();
const text = z.string().nullish().transform(value => value ?? "");
const optionalTime = z.string().nullish().transform(value => value ?? null);
const list = <T extends z.ZodTypeAny>(item: T) => z.array(item).nullish().transform(value => value ?? []);
const flag = z.boolean().nullish().transform(value => value ?? false);

export const AnalyticsReportSchema = z.object({
    Final: flag,
    RefreshedAt: optionalTime,
    StartAt: z.string(),
    FinishAt: optionalTime,
    Totals: z.object({Teams: count, Registered: count, InTeams: count, Entered: count, Scored: count, Tasks: count, SolvedTasks: count, Solves: count, Answers: count, Wrong: count, FirstSolveAt: optionalTime}),
    BucketMinutes: count,
    Buckets: list(z.object({At: z.string(), Solves: count})),
    LeaderChanges: count,
    Moments: list(z.object({At: z.string(), Kind: z.enum(["first_solve", "first_hard", "first_expert", "leader", "last_solve"]), TeamName: text, TaskName: text, Points: count.nullish().transform(value => value ?? 0)})),
    Tasks: list(z.object({ChallengeID: z.string(), Name: z.string(), ModuleID: z.string(), ModuleName: text, Difficulty: text, Points: count, Solved: count, Tried: count, MedianSeconds: count.nullish().transform(value => value ?? null), FirstTeam: text, FirstAt: optionalTime})),
    Teams: list(z.object({TeamID: z.string(), Name: z.string(), Rank: count, Points: count, Solved: count, Members: count})),
    Cells: list(z.object({TeamID: z.string(), ChallengeID: z.string(), Solved: z.boolean()})),
    PeopleHidden: flag,
    TopParticipants: list(z.object({Name: text, TeamName: text, Points: count, Solves: count})),
    Hints: z.object({Opened: count, SolvedAfter: count, ByTask: list(z.object({Name: z.string(), Count: count}))}).nullish().transform(value => value ?? null),
    Stands: z.object({Deployed: count, Failures: count}).nullish().transform(value => value ?? null),
});
export type AnalyticsReport = z.infer<typeof AnalyticsReportSchema>;

export const getAnalyticsReport = (eventID: string) => analyticsRequest(eventID, "report", AnalyticsReportSchema);

export type ReportFileKind = "report" | "results" | "archive";
const extension: Record<ReportFileKind, string> = {report: "pdf", results: "pdf", archive: "zip"};

export async function downloadReportFile(eventID: string, kind: ReportFileKind, password: string): Promise<void> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/analytics/report/files`, {
        method: "POST", credentials: "include", cache: "no-store", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({Kind: kind, Password: password}),
    });
    if (!response.ok) throw await manageApiError(response);
    const href = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = href;
    link.download = `${kind}-${new Date().toISOString().slice(0, 10)}.${extension[kind]}`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export const REPORT_BUNDLE_PATH = "analytics/report/export.zip";

export function reportFileName(at: Date = new Date()): string {
    return `analytics-report-${at.toISOString().slice(0, 10)}.zip`;
}
