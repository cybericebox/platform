import {z} from "zod";
import {requireApiOrigin} from "@/utils/origins";

const openingSchema = z.object({EventID: z.string(), AvailableFrom: z.string(), CreatedAt: z.string(), CanChangeDate: z.boolean()});

export type EventOpening = z.infer<typeof openingSchema>;

// When the site of the event opens, told only to a signed-in person with a role in it. Everybody else, an open site
// and an unknown address answer alike; any failed answer reads as «nothing to tell».
export async function getEventOpening(): Promise<EventOpening | null> {
    const response = await fetch(`${requireApiOrigin()}/api/events/self/opening`, {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}});
    if (!response.ok) return null;
    const envelope = z.object({Data: openingSchema}).safeParse(await response.json());
    return envelope.success ? envelope.data.Data : null;
}
