import {z} from "zod";
import {manageApiError} from "@/api/manage";
import {versionedRead, versionedWrite} from "@/api/versioned";
import {ContentBlockSchema} from "@/types/eventContent";
import {requireApiOrigin} from "@/utils/origins";

export const formInputSchema = z.enum(["text", "long_text", "number", "select", "multi_select", "checkbox", "file", "date"]);
// "doc" and "zip" were saved before the formats were split: Word and archives.
export const fileKindSchema = z.enum(["pdf", "image", "word", "excel", "powerpoint", "text", "archive", "doc", "zip"])
    .transform(kind => kind === "doc" ? "word" : kind === "zip" ? "archive" : kind);
export const formFieldSchema = z.object({
    id: z.string(), type: z.literal("field"), key: z.string(), input: formInputSchema,
    label: z.string(), help: z.string().optional(), required: z.boolean().optional(),
    options: z.array(z.string()).optional(),
    // A “File” question: allowed formats and the size limit in MB.
    fileTypes: z.array(fileKindSchema).optional(),
    maxSizeMB: z.number().int().optional(),
    // A “Date / time” question: a day ("YYYY-MM-DD"), a time of day ("HH:MM") or a
    // UTC ISO datetime, with optional limits. "none" is a draft with neither ticked.
    dateMode: z.enum(["date", "time", "datetime", "none"]).optional(),
    minDate: z.string().optional(),
    maxDate: z.string().optional(),
    // The captain (team fields) or the participant (own fields) may change this answer later.
    editable: z.boolean().optional(),
    // Hidden from participants everywhere; organizers fill it in the tables. Never required.
    staffOnly: z.boolean().optional(),
    // A sensitive question: staff see the answer only with the personal-data key; it is deleted some days after the event.
    sensitive: z.boolean().optional(),
    // «Перевірка відповіді»: one rule on the answer beyond its type, with the organiser's own error text.
    check: z.object({type: z.enum(["text", "number", "length", "pattern", "count"]), op: z.string(), value: z.string().optional(), min: z.number().optional(), max: z.number().optional(), integer: z.boolean().optional(), message: z.string().optional()}).optional(),
    // Another look of the same answer: a one-of-options question as buttons, a number as a scale 1..scaleMax.
    look: z.enum(["radio", "scale"]).optional(),
    scaleMax: z.number().int().optional(),
    lowLabel: z.string().optional(),
    highLabel: z.string().optional(),
    condition: z.object({fieldKey: z.string(), operator: z.enum(["equals", "not_equals", "before", "after"]), value: z.union([z.string(), z.number(), z.boolean()])}).optional(),
});
export const formBlockSchema = z.union([formFieldSchema, ContentBlockSchema]);
export const formDocumentSchema = z.object({blocks: z.array(formBlockSchema).nullable().transform(blocks => blocks ?? [])});
// RequireExisting/BlockSubmissions: what people who answered before a required
// field was added must do; Answered counts them (organizer views only).
export const participantFormSchema = z.object({
    Version: z.number().int(), Enabled: z.boolean(), Required: z.boolean(), Document: formDocumentSchema,
    RequireExisting: z.boolean().optional(), BlockSubmissions: z.boolean().optional(), Answered: z.number().int().optional(),
});
export type FormField = z.infer<typeof formFieldSchema>;
export type FileKind = z.output<typeof fileKindSchema>;
export type ConditionOperator = NonNullable<FormField["condition"]>["operator"];
export type FormBlock = z.infer<typeof formBlockSchema>;
export type FormDocument = z.infer<typeof formDocumentSchema>;
export type ParticipantForm = z.infer<typeof participantFormSchema>;
// RequireExisting/BlockSubmissions are sent only when the organizer chose them;
// left out, the previous version's policy carries over.
export type ParticipantFormInput = Pick<ParticipantForm, "Enabled" | "Required" | "Document"> & {RequireExisting?: boolean; BlockSubmissions?: boolean};

export async function getManageParticipantForm(eventID: string): Promise<ParticipantForm | null> {
    const api = requireApiOrigin();
    const response = await versionedRead(eventID, "participant-form", () => fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/participant-form`, {
        credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    }));
    if (response.status === 404) return null;
    if (!response.ok) throw await manageApiError(response);
    // No form yet: an empty answer, or «not found» from an older server.
    return z.object({Data: participantFormSchema.nullish()}).parse(await response.json()).Data ?? null;
}

export async function putManageParticipantForm(eventID: string, input: ParticipantFormInput): Promise<ParticipantForm> {
    const api = requireApiOrigin();
    const response = await versionedWrite(eventID, "participant-form", version => fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/participant-form`, {
        method: "PUT", credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", "Content-Type": "application/json", ...version}, body: JSON.stringify(input),
    }));
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: participantFormSchema}).parse(await response.json()).Data;
}
