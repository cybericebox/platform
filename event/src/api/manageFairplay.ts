import {z} from "zod";
import {manageApiError} from "@/api/manage";
import {requireApiOrigin} from "@/utils/origins";

// Fair play for the jury: cases (facts about one or two teams, one decision with a reason) and the reports of the teams
// (problems for the organisers, appeals for the jury). /api/events/{id}/manage/fairplay/*. The log never carries an
// address, a network or a place, and says nothing about guilt.
const id = z.string().uuid();
const nullableID = id.nullish().transform(value => value ?? null);
const nullableTime = z.string().nullish().transform(value => value ?? null);

export const CASE_STATUSES = ["open", "decided", "withdrawn"] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

const caseTeam = z.object({ID: id, Role: z.enum(["subject", "related"]).catch("related"), Name: z.string().nullish().transform(value => value ?? "")});
export const caseItemSchema = z.object({
    ID: id, Rule: z.string(), Level: z.enum(["strong", "check"]).catch("check"), Status: z.enum(CASE_STATUSES).catch("open"),
    Sequence: z.number().int().nullish().transform(value => value ?? 1), PreviousID: nullableID, OpenedAt: z.string(), UpdatedAt: z.string(),
    Outcome: z.number().int().nullish().transform(value => value ?? null), DecidedAt: nullableTime,
    Teams: z.array(caseTeam).nullish().transform(value => value ?? []), FactCount: z.number().int().nullish().transform(value => value ?? 0),
    // What a row of the table says, from the first fact of the case.
    ChallengeID: nullableID, ChallengeName: z.string().nullish().transform(value => value ?? ""), HappenedAt: nullableTime,
    NoAccess: z.boolean().nullish().transform(value => value ?? false), NoLab: z.boolean().nullish().transform(value => value ?? false),
    ReportKind: z.string().nullish().transform(value => value ?? ""), AuthorName: z.string().nullish().transform(value => value ?? ""),
});
export type CaseItem = z.infer<typeof caseItemSchema>;

// Person: who sent the flag (only for readers of the attempts) or who opened the case by hand.
const fact = z.object({Kind: z.string(), ChallengeID: nullableID, At: z.string(), Payload: z.record(z.string(), z.unknown()).nullish().transform(value => value ?? {}), Person: z.string().nullish().transform(value => value ?? "")});
// A moment around the facts: a team of the case solved a task they name, or the subject first opened it.
const moment = z.object({Kind: z.enum(["solved", "first_open"]), TeamID: id, ChallengeID: id, At: z.string()});
const decision = z.object({Kind: z.enum(["decision", "revision"]).catch("decision"), Outcome: z.number().int(), Reason: z.string().nullish().transform(value => value ?? ""), DecidedBy: nullableID, DecidedAt: z.string()});
export const caseDetailSchema = caseItemSchema.extend({
    Reason: z.string().nullish().transform(value => value ?? ""), DecidedBy: nullableID, TeamMessage: z.string().nullish().transform(value => value ?? ""), TeamNotifiedAt: nullableTime,
    // The retention period is over: every text of the case is empty and the facts carry no payload.
    TextsErased: z.boolean().nullish().transform(value => value ?? false),
    Facts: z.array(fact).nullish().transform(value => value ?? []), Events: z.array(moment).nullish().transform(value => value ?? []), Decisions: z.array(decision).nullish().transform(value => value ?? []),
});
export type CaseDetail = z.infer<typeof caseDetailSchema>;
export type CaseFact = z.infer<typeof fact>;

// 0 nothing (the team hears nothing), 1 warning, 2 answer annulled, 3 team suspended, 4 team excluded, 5 person excluded.
export const OUTCOMES = [0, 1, 2, 3, 4, 5] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const REPORT_KINDS = ["problem", "appeal"] as const;
export const reportSchema = z.object({
    ID: id, TeamID: id, TeamName: z.string().nullish().transform(value => value ?? ""), Kind: z.enum(REPORT_KINDS).catch("problem"), ChallengeID: nullableID, CaseID: nullableID,
    Body: z.string().nullish().transform(value => value ?? ""),
    // The platform's own facts: the team, the task and the state of the machines when the report was written.
    Context: z.object({machines: z.object({desired: z.string().nullish(), actual: z.string().nullish(), ready: z.boolean().nullish(), failure: z.string().nullish()}).nullish()}).passthrough().nullish().transform(value => value ?? {}),
    Status: z.enum(["open", "answered"]).catch("open"), Answer: z.string().nullish().transform(value => value ?? ""), AnsweredBy: nullableID, AnsweredAt: nullableTime, OpenedCaseID: nullableID, CreatedAt: z.string(),
});
export type Report = z.infer<typeof reportSchema>;

// The full codes of the server (inform code * 10000 + the fair play object code 40 * 100 + detail 01..11): model/fairPlayCase/errors.go.
export const fairplayError = {caseNotFound: 34001, alreadyDecided: 74002, outcomeUnavailable: 24003, reason: 24004, invalidTarget: 24005, reportNotFound: 34006, reportLimit: 74007, reportInvalid: 24008, answeredAlready: 74009, noDecision: 74010, sameDecider: 74011} as const;
export const MAX_FAIRPLAY_REASON = 1000;
export const MAX_FAIRPLAY_ANSWER = 2000;

async function call<T>(eventID: string, path: string, schema: z.ZodType<T>, method: "GET" | "POST" = "GET", payload?: unknown): Promise<T> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/fairplay${path}`, {
        method, credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", ...(payload === undefined ? {} : {"Content-Type": "application/json"})},
        body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: schema}).parse(await response.json()).Data;
}
const list = <T extends z.ZodTypeAny>(item: T) => z.array(item).nullish().transform(value => value ?? []);

// A page of a list as the server cuts it: its own search, filters and order.
export type PageQuery = {page: number; pageSize: number; search?: string; sortBy?: string; sortDir?: "asc" | "desc"; status?: readonly string[]; rule?: readonly string[]; kind?: readonly string[]; teamId?: string};
export type Paged<T> = {Items: T[]; Total: number};
function pageParams({page, pageSize, search, sortBy, sortDir, status, rule, kind, teamId}: PageQuery) {
    const params = new URLSearchParams({page: String(page), pageSize: String(pageSize)});
    if (search) params.set("search", search);
    if (teamId) params.set("teamId", teamId);
    if (sortBy) {params.set("sortBy", sortBy); params.set("sortDir", sortDir ?? "asc");}
    for (const [name, values] of Object.entries({status, rule, kind})) for (const value of values ?? []) params.append(name, value);
    return params;
}
const paged = <T extends z.ZodTypeAny>(item: T) => z.object({Items: list(item), Total: z.number().int()});
export const getCasesPage = (eventID: string, query: PageQuery): Promise<Paged<CaseItem>> => call(eventID, `/cases?${pageParams(query)}`, paged(caseItemSchema)) as Promise<Paged<CaseItem>>;
export const getReportsPage = (eventID: string, query: PageQuery): Promise<Paged<Report>> => call(eventID, `/reports?${pageParams(query)}`, paged(reportSchema)) as Promise<Paged<Report>>;

// The names of the tasks of the event: a case names a task by its id; this is the page's own route for the names.
const taskRow = z.object({ID: id, Name: z.string().nullish().transform(value => value ?? "")});
// A task comes with its module (absent from an older backend: then there is nothing to narrow by).
const moduleTaskRow = taskRow.extend({ModuleID: z.string().nullish().transform(value => value ?? ""), ModuleName: z.string().nullish().transform(value => value ?? "")});
export type CaseTask = z.infer<typeof moduleTaskRow>;
export const getTasks = (eventID: string) => call(eventID, "/tasks", list(moduleTaskRow));
export const getCase = (eventID: string, caseID: string) => call(eventID, `/cases/${encodeURIComponent(caseID)}`, caseDetailSchema);
export const getCaseTeams = (eventID: string) => call(eventID, "/teams", list(taskRow));
export type NewCase = {TeamID: string; ChallengeID?: string; Note: string};
export const openCase = (eventID: string, input: NewCase) => call(eventID, "/cases", caseDetailSchema, "POST", input);
export type DecisionInput = {Outcome: Outcome; Reason: string; TeamID?: string; ChallengeID?: string; UserID?: string};
export const decideCase = (eventID: string, caseID: string, input: DecisionInput) => call(eventID, `/cases/${encodeURIComponent(caseID)}/decision`, z.unknown(), "POST", input);
export const reviseCase = (eventID: string, caseID: string, input: DecisionInput) => call(eventID, `/cases/${encodeURIComponent(caseID)}/revision`, z.unknown(), "POST", input);

// The reports a case was opened from.
export const getCaseReports = (eventID: string, caseID: string) => call(eventID, `/reports?${new URLSearchParams({pageSize: "100", openedCaseId: caseID})}`, list(reportSchema));
export const answerReport = (eventID: string, reportID: string, answer: string) => call(eventID, `/reports/${encodeURIComponent(reportID)}/answer`, z.unknown(), "POST", {Answer: answer});
// «Відкрити випадок»: the same case when pressed twice.
export const openCaseFromReport = (eventID: string, reportID: string) => call(eventID, `/reports/${encodeURIComponent(reportID)}/case`, caseDetailSchema, "POST");
