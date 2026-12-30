import {z} from "zod";
import {manageApiError} from "@/api/manage";
import {versionedRead, versionedWrite} from "@/api/versioned";
import {participantFormSchema, type ParticipantForm, type ParticipantFormInput} from "@/api/manageParticipantForm";
import {requireApiOrigin} from "@/utils/origins";

export async function getManageTeamFields(eventID: string): Promise<ParticipantForm | null> {
    const api = requireApiOrigin();
    const response = await versionedRead(eventID, "team-fields", () => fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/team-fields`, {
        credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    }));
    if (response.status === 404) return null;
    if (!response.ok) throw await manageApiError(response);
    // No form yet: an empty answer, or «not found» from an older server.
    return z.object({Data: participantFormSchema.nullish()}).parse(await response.json()).Data ?? null;
}

export async function putManageTeamFields(eventID: string, input: ParticipantFormInput): Promise<ParticipantForm> {
    const api = requireApiOrigin();
    const response = await versionedWrite(eventID, "team-fields", version => fetch(`${api}/api/events/${encodeURIComponent(eventID)}/manage/team-fields`, {
        method: "PUT", credentials: "include", cache: "no-store",
        headers: {Accept: "application/json", "Content-Type": "application/json", ...version}, body: JSON.stringify(input),
    }));
    if (!response.ok) throw await manageApiError(response);
    return z.object({Data: participantFormSchema}).parse(await response.json()).Data;
}
