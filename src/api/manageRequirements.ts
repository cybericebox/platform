import {z} from "zod";
import {manageApiError} from "@/api/manage";
import {requirementStateSchema, ruleSchema, gateSchema, type RuleInput} from "@/api/requirements";
import {requireApiOrigin} from "@/utils/origins";

// The organiser's side of the requirements: the rules of a form, what they would stop, who has answered, the decisions.
const id = z.string().uuid();
const nullableTime = z.string().nullish().transform(value => value ?? null);
const nullableID = id.nullish().transform(value => value ?? null);

export const assignmentSchema = z.object({
    ID: id, FormID: id, Rule: ruleSchema, BlocksEnabled: z.boolean().nullish().transform(value => value ?? false), BlocksNow: z.boolean().nullish().transform(value => value ?? false), CreatedAt: z.string(),
});
export type FormAssignment = z.infer<typeof assignmentSchema>;

export const impactSchema = z.object({People: z.number().int().nullish().transform(value => value ?? 0), Teams: z.number().int().nullish().transform(value => value ?? 0)});
export type RequirementImpact = z.infer<typeof impactSchema>;

// One row per person, or per team for a requirement of a team (then UserID is the delivery the row stands for).
export const deliverySchema = z.object({
    FormVersionID: id, UserID: id, AssignmentID: id,
    Presentation: z.string(), Dismissible: z.boolean().nullish().transform(value => value ?? false), Gates: z.array(gateSchema).nullish().transform(value => value ?? []),
    CompletedAt: nullableTime, CreatedAt: z.string(),
    State: requirementStateSchema,
    SubmittedAt: nullableTime, ReviewedAt: nullableTime, WaivedAt: nullableTime, ReviewedBy: nullableID, WaivedBy: nullableID,
    ReturnReason: z.string().nullish().transform(value => value ?? ""), WaiveReason: z.string().nullish().transform(value => value ?? ""),
    DeadlineAt: nullableTime, Overdue: z.boolean().nullish().transform(value => value ?? false),
    AnsweredBy: nullableID, TeamID: nullableID, Members: z.number().int().nullish().transform(value => value ?? 0),
});
export type FormDelivery = z.infer<typeof deliverySchema>;

async function call<T>(eventID: string, path: string, schema: z.ZodType<T>, method = "GET", body?: unknown): Promise<T> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/${path}`, {
        method, credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", ...(body === undefined ? {} : {"Content-Type": "application/json"})},
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: schema}).parse(await response.json()).Data;
}

const formPath = (formID: string) => `forms/${encodeURIComponent(formID)}`;

export const getFormAssignments = (eventID: string, formID: string) => call(eventID, `${formPath(formID)}/assignments`, z.array(assignmentSchema).nullish().transform(value => value ?? []));
// One page of the deliveries, oldest first. The server sends the cursor of the next page in X-Next-Cursor (exposed by CORS);
// without it the page is the last one. The cursor is opaque: it goes back as it came.
export type DeliveriesPage = {rows: FormDelivery[]; next: string | null};
export async function getFormDeliveriesPage(eventID: string, formID: string, cursor?: string): Promise<DeliveriesPage> {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/${formPath(formID)}/deliveries${query}`, {
        credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    });
    if (!response.ok) throw await manageApiError(response);
    const rows = z.object({Data: z.array(deliverySchema).nullish().transform(value => value ?? [])}).parse(await response.json()).Data;
    return {rows, next: response.headers.get("X-Next-Cursor") || null};
}
export const getAssignmentImpact = (eventID: string, formID: string, assignmentID: string) => call(eventID, `${formPath(formID)}/assignments/${encodeURIComponent(assignmentID)}/impact`, impactSchema);

// ForExisting: the people who already passed the moment of a signal trigger get the form now (the server's default is yes).
export type NewRule = {Rule: RuleInput; IncludeFuture: boolean; Enabled: boolean; BlocksEnabled?: boolean; ForExisting?: boolean};
export const createFormRule = (eventID: string, formID: string, input: NewRule) => call(eventID, `${formPath(formID)}/deliveries`, z.unknown(), "POST", input).then(() => undefined);

// Switching on carries the number of people the organiser saw in the impact; a changed number is refused (71334, context people and teams).
export const setAssignmentBlocks = (eventID: string, formID: string, assignmentID: string, enabled: boolean, expectedPeople: number) =>
    call(eventID, `${formPath(formID)}/assignments/${encodeURIComponent(assignmentID)}/blocks`, assignmentSchema, "PUT", {Enabled: enabled, ExpectedPeople: expectedPeople});

const decisionPath = (formID: string, userID: string, action: string) => `${formPath(formID)}/deliveries/${encodeURIComponent(userID)}/${action}`;
export const acceptDelivery = (eventID: string, formID: string, userID: string) => call(eventID, decisionPath(formID, userID, "accept"), deliverySchema.partial({FormVersionID: true, AssignmentID: true}), "POST");
export const returnDelivery = (eventID: string, formID: string, userID: string, reason: string) => call(eventID, decisionPath(formID, userID, "return"), deliverySchema.partial({FormVersionID: true, AssignmentID: true}), "POST", {Reason: reason});
export const waiveDelivery = (eventID: string, formID: string, userID: string, reason: string) => call(eventID, decisionPath(formID, userID, "waive"), deliverySchema.partial({FormVersionID: true, AssignmentID: true}), "POST", {Reason: reason});

// The automatic reminders of a rule on or off (switching on needs a deadline: the server refuses it without one).
export const setAssignmentRemind = (eventID: string, formID: string, assignmentID: string, enabled: boolean) =>
    call(eventID, `${formPath(formID)}/assignments/${encodeURIComponent(assignmentID)}/remind`, z.unknown(), "PUT", {Enabled: enabled}).then(() => undefined);
// Reminds by hand the people who have not answered; 0 when nobody is left to remind (not an error).
export const remindAssignment = (eventID: string, formID: string, assignmentID: string) =>
    call(eventID, `${formPath(formID)}/assignments/${encodeURIComponent(assignmentID)}/remind`, z.object({Reminded: z.number().int().nullish().transform(value => value ?? 0)}), "POST").then(result => result.Reminded);
// Withdraws what was not answered; the answers stay.
export const deleteAssignment = (eventID: string, formID: string, assignmentID: string) =>
    call(eventID, `${formPath(formID)}/assignments/${encodeURIComponent(assignmentID)}`, z.unknown(), "DELETE").then(() => undefined);
