import {z} from "zod";
import {manageApiError} from "@/api/manage";
import {requireApiOrigin} from "@/utils/origins";

// «Головна»: GET .../manage/overview, one compact read. A block the caller may not open is null (or left out).
const id = z.string().uuid();
const count = z.number().int();
const text = z.string().nullish().transform(value => value ?? "");
const some = <T extends z.ZodTypeAny>(item: T) => item.nullish().transform(value => value ?? null);
// null: no right to the page of the list; []: nothing in it yet.
const list = <T extends z.ZodTypeAny>(item: T) => z.array(item).nullish().transform(value => value ?? null);

export const ManageOverviewSchema = z.object({
    Numbers: z.object({Participants: some(count), Teams: some(count), Modules: some(count), Tasks: some(count), Organisers: some(count), Pages: some(count), Solves: some(count), Answers: some(count)}),
    // The other troubles the page reads where they are dealt with; only the violations come from here.
    Attention: some(z.object({Violations: some(z.object({Count: count, Rule: text, TeamName: text, CaseID: id.nullish()}))})),
    NewPeople: list(z.object({At: z.string(), Kind: z.enum(["participants", "team_created", "captain_changed", "team_changed"]).catch("team_changed"), TeamName: text, Count: count.nullish().transform(value => value ?? 0)})),
    Top: list(z.object({Rank: count, TeamID: id, Name: text, Points: count})),
    Recent: list(z.object({At: z.string(), Kind: z.string(), TeamName: text, ObjectName: text, Count: count.nullish().transform(value => value ?? 0)})),
});
export type ManageOverview = z.infer<typeof ManageOverviewSchema>;

export async function getManageOverview(eventID: string): Promise<ManageOverview> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/overview`, {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}});
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: ManageOverviewSchema}).parse(await response.json()).Data;
}
