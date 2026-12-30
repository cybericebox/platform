import {z} from "zod";
import {manageApiError} from "@/api/manage";
import {requireApiOrigin} from "@/utils/origins";
import {t} from "@/i18n/t";

// Which module images cannot start. The event keeps no registry credentials: an image is either public, from the
// platform registry, or has to be uploaded to the module as an archive.

export const unavailableReasons = ["not_configured", "not_found", "unauthorized", "unreachable", "needs_key", "invalid_reference"] as const;

const unavailableSchema = z.object({Image: z.string(), Status: z.string(), Reason: z.string().nullish().transform(value => value ?? "")});
export type UnavailableImage = z.infer<typeof unavailableSchema>;
const availabilitySchema = z.array(z.object({
    EventExerciseID: z.string(), ExerciseID: z.string(), ExerciseName: z.string().nullish().transform(value => value ?? ""),
    Unavailable: z.array(unavailableSchema).nullish().transform(value => value ?? []),
}));

// The text of a reason; an unknown code falls back to the generic line.
export function unavailableReasonText(reason: string): string {
    return t((unavailableReasons as readonly string[]).includes(reason) ? `manage.images.reason.${reason}` : "manage.images.reason.unknown");
}

// Only the attachments with at least one unavailable image, keyed by the event exercise id.
export async function getImageAvailability(eventID: string): Promise<Map<string, UnavailableImage[]>> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/manage/images/availability`, {
        credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    });
    if (!response.ok) throw await manageApiError(response);
    const items = z.object({Data: availabilitySchema.nullish().transform(value => value ?? [])}).parse(await response.json()).Data;
    return new Map(items.filter(item => item.Unavailable.length > 0).map(item => [item.EventExerciseID, item.Unavailable]));
}
