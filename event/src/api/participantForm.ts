import {z} from "zod";
import type {AnswerFile} from "@/api/answerFiles";
import {participantFormSchema} from "@/api/manageParticipantForm";
import {readApiError, readApiErrorCode, readRetryAfter} from "@/api/apiErrors";
import {joinInfoSchema, type JoinInfo} from "@/api/clientAuth";
import {requireApiOrigin} from "@/utils/origins";

export type ParticipantAnswer = string | number | boolean | string[] | AnswerFile;
export type ParticipantAnswers = Record<string, ParticipantAnswer>;

export class ParticipantJoinError extends Error {
    constructor(readonly status: number, readonly code?: number, readonly retryAfter?: number, readonly context?: Record<string, unknown>) { super(`Participant join request failed: ${status}`); }
}

function url(path: string): string {
    const api = requireApiOrigin();
    return `${api}/api/events/self/${path}`;
}

async function data<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
    if (!response.ok) {
        const {code, context} = await readApiError(response);
        throw new ParticipantJoinError(response.status, code, readRetryAfter(response), context);
    }
    return z.object({Data: schema}).parse(await response.json()).Data;
}

// The form with the caller's stored answers: organizers may have prefilled
// some (CSV import), and a non-editable field with a value is locked.
const selfParticipantFormSchema = participantFormSchema.extend({
    Answers: z.record(z.string(), z.unknown()).nullish().transform(value => (value ?? {}) as ParticipantAnswers),
});
export type SelfParticipantForm = z.infer<typeof selfParticipantFormSchema>;

export async function getSelfParticipantForm(): Promise<SelfParticipantForm | null> {
    const response = await fetch(url("participant-form"), {credentials: "include", cache: "no-store"});
    if (response.status === 404) return null;
    return data(response, selfParticipantFormSchema);
}

export async function submitSelfParticipantForm(eventID: string, answers: ParticipantAnswers): Promise<void> {
    const response = await fetch(url("participant-form"), {
        method: "POST", credentials: "include", cache: "no-store",
        headers: {"Content-Type": "application/json"}, body: JSON.stringify({Answers: answers}),
    });
    await data(response, z.unknown());
}

export async function joinSelfEvent(): Promise<number> {
    const response = await fetch(url("join"), {method: "POST", credentials: "include", cache: "no-store"});
    return (await data(response, z.object({Status: z.number().int()}))).Status;
}

export async function acceptSelfInvitation(): Promise<JoinInfo> {
    const response = await fetch(url("invitation/accept"), {method: "POST", credentials: "include", cache: "no-store"});
    return data(response, joinInfoSchema);
}

export async function declineSelfInvitation(): Promise<void> {
    const response = await fetch(url("invitation/decline"), {method: "POST", credentials: "include", cache: "no-store"});
    if (!response.ok) throw new ParticipantJoinError(response.status, await readApiErrorCode(response), readRetryAfter(response));
}

const pseudonymSchema = z.object({Pseudonym: z.string().nullable(), DisplayName: z.string()});
export type PseudonymResult = z.infer<typeof pseudonymSchema>;

// W3 builds the UI; `null` or an empty string clears the pseudonym.
export async function putSelfPseudonym(pseudonym: string | null): Promise<PseudonymResult> {
    const response = await fetch(url("pseudonym"), {
        method: "PUT", credentials: "include", cache: "no-store",
        headers: {"Content-Type": "application/json"}, body: JSON.stringify({Pseudonym: pseudonym || null}),
    });
    return data(response, pseudonymSchema);
}

const ownAnswersSchema = z.object({
    Form: participantFormSchema,
    Answers: z.record(z.string(), z.unknown()).nullish().transform(value => (value ?? {}) as ParticipantAnswers),
    Editable: z.boolean(),
    // ErasedAnswers: questions whose answers were removed after their retention period; they read «deleted» and are not asked again.
    ErasedAnswers: z.array(z.string()).nullish(),
    // Required fields the organizer asked everyone for and the caller has not filled.
    Missing: z.array(z.string()).nullish(),
    Blocking: z.boolean().optional(),
});
export type OwnParticipantAnswers = z.infer<typeof ownAnswersSchema>;
// The caller's registration answers; only `editable` fields change after approval.
export async function getOwnParticipantAnswers(): Promise<OwnParticipantAnswers | null> {
    const response = await fetch(url("participant-answers"), {credentials: "include", cache: "no-store"});
    if (response.status === 404) return null;
    // An event that asks nothing answers with no data.
    return (await data(response, ownAnswersSchema.nullish())) ?? null;
}

export async function putOwnParticipantAnswers(eventID: string, answers: ParticipantAnswers): Promise<OwnParticipantAnswers> {
    const response = await fetch(url("participant-answers"), {
        method: "PUT", credentials: "include", cache: "no-store",
        headers: {"Content-Type": "application/json"}, body: JSON.stringify({Answers: answers}),
    });
    return data(response, ownAnswersSchema);
}
