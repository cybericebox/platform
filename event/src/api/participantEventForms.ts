import {z} from "zod";
import {readRetryAfter} from "@/api/apiErrors";
import {ManageApiError} from "@/api/manage";
import {genericFormSchema} from "@/api/manageFormResponses";
import {requireApiOrigin} from "@/utils/origins";
import {manageApiError} from "@/api/manage";
import {requirementStateSchema} from "@/api/requirements";
import type {AnswerFile} from "@/api/answerFiles";
import {list} from "@/api/wire";

const id = z.string().uuid();
const pendingFormSchema = z.object({
    Form: genericFormSchema, FormVersionID: id,
    Presentation: z.enum(["modal", "banner", "task"]).catch("modal"), Dismissible: z.boolean(),
    Gates: z.array(z.string()).nullable().transform(gates => gates ?? []), CreatedAt: z.string(),
    // pending: answer it; submitted: waits for the organiser; returned: answer again (ReturnReason says why).
    State: requirementStateSchema,
    ReturnReason: z.string().nullish().transform(value => value ?? ""),
    DeadlineAt: z.string().nullish().transform(value => value ?? null),
    // BlocksNow: it holds back what its gates name at this moment; Overdue: the deadline has passed and it is not done.
    BlocksNow: z.boolean().nullish().transform(value => value ?? false), Overdue: z.boolean().nullish().transform(value => value ?? false),
});
export type PendingEventForm = z.infer<typeof pendingFormSchema>;
export type EventFormAnswers = Record<string, string | number | boolean | string[] | AnswerFile>;
// Submitting while the answer waits or is settled (71331 on the wire): refetch the list and say so.
export const FORM_STATE_CONFLICT = 1331;

async function request<T>(eventID: string, path: string, schema: z.ZodType<T>): Promise<T> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/forms/${path}`, {
        credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    });
    if (!response.ok) throw new ManageApiError(response.status, undefined, readRetryAfter(response));
    return z.object({Data: schema}).parse(await response.json()).Data;
}

export async function getPendingEventForms(eventID: string): Promise<PendingEventForm[]> {
    return request(eventID, "pending", list(pendingFormSchema));
}

export async function getOwnEventForm(eventID: string, formID: string) {
    return request(eventID, encodeURIComponent(formID), genericFormSchema);
}

export async function submitEventForm(eventID: string, formID: string, formVersionID: string, answers: EventFormAnswers): Promise<void> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/forms/${encodeURIComponent(formID)}/response`, {
        method: "POST", credentials: "include", cache: "no-store", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({FormVersionID: formVersionID, Answers: answers}),
    });
    if (!response.ok) throw await manageApiError(response);
}
