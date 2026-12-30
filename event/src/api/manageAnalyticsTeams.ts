import {z} from "zod";
import {analyticsRequest} from "@/api/manageAnalytics";
import {moderatorsFlag, organisersNamed} from "@/utils/teamName";

// «Команди»: GET /events/{id}/manage/analytics/teams and one team of it. An individual event answers with its
// participants as teams of one.

const count = z.number().int();
const list = <T extends z.ZodTypeAny>(item: T) => z.array(item).nullish().transform(value => value ?? []);
const optionalTime = z.string().nullish().transform(value => value ?? null);
const text = z.string().nullish().transform(value => value ?? "");

const teamSchema = z.object({TeamID: z.string(), Name: text, LastActionAt: optionalTime, Solved: count, Tasks: count, Wrong: count, Hints: count, Hidden: z.boolean().optional(), Moderators: moderatorsFlag}).transform(organisersNamed("Name"));
export type AnalyticsTeamRow = z.infer<typeof teamSchema>;

export const AnalyticsTeamsSchema = z.object({Teams: list(teamSchema), Final: z.boolean().nullish().transform(value => value ?? false)});

export const AnalyticsTeamSchema = z.object({
    Team: teamSchema,
    Modules: list(z.object({ModuleID: z.string(), Name: text, Solved: count, Tasks: count})),
    Stuck: list(z.object({ChallengeID: z.string(), Name: text, Wrong: count, LastAt: z.string()})),
    PeopleHidden: z.boolean().nullish().transform(value => value ?? false),
    Members: list(z.object({UserID: z.string(), Name: text, Solved: list(z.string())})),
    Actions: list(z.object({Kind: z.enum(["solved", "wrong", "hint", "opened"]), ChallengeID: z.string(), Challenge: text, At: z.string()})),
});
export type AnalyticsTeam = z.infer<typeof AnalyticsTeamSchema>;

export const getAnalyticsTeams = (eventID: string) => analyticsRequest(eventID, "teams", AnalyticsTeamsSchema);
export const getAnalyticsTeam = (eventID: string, teamID: string) => analyticsRequest(eventID, `teams/${encodeURIComponent(teamID)}`, AnalyticsTeamSchema);
