import {z} from "zod";
import {manageApiError} from "@/api/manage";
import {requireApiOrigin} from "@/utils/origins";

// The team's own fair play reports: /api/events/{id}/teams/fairplay/reports (handler/eventself/fair_play_reports.go).
// A problem goes to the organisers, an appeal (against the latest decision about the team) to the jury; each is answered once.
const id = z.string().uuid();
export const ownReportSchema = z.object({
    ID: id, Kind: z.enum(["problem", "appeal"]).catch("problem"), ChallengeID: id.nullish().transform(value => value ?? null),
    Body: z.string().nullish().transform(value => value ?? ""), Status: z.enum(["open", "answered"]).catch("open"), Answer: z.string().nullish().transform(value => value ?? ""),
    AnsweredAt: z.string().nullish().transform(value => value ?? null), CreatedAt: z.string(),
});
export type OwnReport = z.infer<typeof ownReportSchema>;

// Full codes of the server: model/fairPlayCase/errors.go (inform code * 10000 + the fair play object code 40 * 100 + detail).
// limit: too many waiting reports, or a second appeal waiting.
export const reportError = {limit: 74007, invalid: 24008, noDecision: 74010} as const;
// The team is suspended or excluded: it cannot answer now (model/eventTeam/errors.go, 25 and 26 of the team object).
export const TEAM_STANDING_CODES: readonly number[] = [71725, 71726];
export const MAX_REPORT_BODY = 2000;

const url = (eventID: string) => `${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/teams/fairplay/reports`;

export async function getOwnReports(eventID: string): Promise<OwnReport[]> {
    const response = await fetch(url(eventID), {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}});
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: z.array(ownReportSchema).nullish().transform(value => value ?? [])}).parse(await response.json()).Data;
}

export async function sendReport(eventID: string, input: {Kind: "problem" | "appeal"; ChallengeID?: string; Body: string}): Promise<OwnReport> {
    const response = await fetch(url(eventID), {
        method: "POST", credentials: "include", cache: "no-store", headers: {Accept: "application/json", "Content-Type": "application/json"},
        body: JSON.stringify(input),
    });
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: ownReportSchema}).parse(await response.json()).Data;
}
