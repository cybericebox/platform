import {z} from "zod";
import {readRetryAfter} from "@/api/apiErrors";
import {ManageApiError, manageApiError} from "@/api/manage";
import {rememberVersion, versionedWrite, versionOfTime} from "@/api/versioned";
import {formDocumentSchema} from "@/api/manageParticipantForm";
import {requireApiOrigin} from "@/utils/origins";
import {list} from "@/api/wire";

const id = z.string().uuid();
export const genericFormSchema = z.object({
    ID: id, EventID: id, Title: z.string(), Enabled: z.boolean(), Required: z.boolean(),
    CurrentVersionID: id, Version: z.number().int(), Document: formDocumentSchema,
    CreatedAt: z.string(), UpdatedAt: z.string(),
    // The days after the event the answers to its sensitive questions are kept (0: it asks none).
    SensitiveRetentionDays: z.number().int().nullish().transform(value => value ?? 0),
    // The days count from the acceptance of the application or a later answer: an event with no finish date.
    SensitiveAfterAcceptance: z.boolean().nullish().transform(value => value ?? false),
    // Somebody has answered: the form is switched off, not deleted. A server that cannot delete forms sends nothing.
    HasAnswers: z.boolean().optional(),
});
const baseAnswerSchema = z.object({
    UserID: id, Name: z.string(), Email: z.string(), Answers: z.record(z.string(), z.unknown()),
    Document: formDocumentSchema, SubmittedAt: z.string(),
    // ErasedAnswers: questions whose answers were removed after their retention period; they read «deleted» and are not asked again.
    ErasedAnswers: z.array(z.string()).nullish(),
});
const genericAnswerSchema = baseAnswerSchema.extend({FormVersionID: id, Version: z.number().int()});

export type ManageGenericForm = z.infer<typeof genericFormSchema>;
export type ManageGenericFormAnswer = z.infer<typeof genericAnswerSchema>;
export type ManageGenericFormInput = Pick<ManageGenericForm, "Title" | "Enabled" | "Required" | "Document">;

async function request<T>(eventID: string, path: string, schema: z.ZodType<T>): Promise<T> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/${path}`, {
        credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    });
    if (!response.ok) throw new ManageApiError(response.status, undefined, readRetryAfter(response));
    return z.object({Data: schema}).parse(await response.json()).Data;
}

// The list carries no ETag: the version of each form is the moment it was last written.
export async function getManageGenericForms(eventID: string): Promise<ManageGenericForm[]> {
    const forms = await request(eventID, "forms", list(genericFormSchema));
    for (const form of forms) rememberVersion(eventID, `form:${form.ID}`, versionOfTime(form.UpdatedAt));
    return forms;
}

async function writeForm(eventID: string, path: string, method: "POST" | "PUT", input: ManageGenericFormInput, formID?: string): Promise<ManageGenericForm> {
    const api = requireApiOrigin();
    const send = (version: Record<string, string> = {}) => fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/${path}`, {
        method, credentials: "include", cache: "no-store", headers: {Accept: "application/json", "Content-Type": "application/json", ...version},
        body: JSON.stringify(input),
    });
    const response = formID ? await versionedWrite(eventID, `form:${formID}`, send) : await send();
    if (!response.ok) throw await manageApiError(response);
    const form = z.object({Data: genericFormSchema}).parse(await response.json()).Data;
    rememberVersion(eventID, `form:${form.ID}`, versionOfTime(form.UpdatedAt));
    return form;
}

export function createManageGenericForm(eventID: string, input: ManageGenericFormInput): Promise<ManageGenericForm> {
    return writeForm(eventID, "forms", "POST", input);
}

export function updateManageGenericForm(eventID: string, formID: string, input: ManageGenericFormInput): Promise<ManageGenericForm> {
    return writeForm(eventID, `forms/${encodeURIComponent(formID)}`, "PUT", input, formID);
}

export async function deleteManageGenericForm(eventID: string, formID: string): Promise<void> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/forms/${encodeURIComponent(formID)}`, {
        method: "DELETE", credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    });
    if (!response.ok) throw await manageApiError(response);
}

export async function getManageGenericFormAnswers(eventID: string, formID: string): Promise<ManageGenericFormAnswer[]> {
    return request(eventID, `forms/${encodeURIComponent(formID)}/answers`, list(genericAnswerSchema));
}
