import {readOnce} from "@/utils/readOnce";
import {z} from "zod";
import {requireApiOrigin} from "@/utils/origins";

// The cheap per-tab call every site makes (backend: GET /api/notifications/pulse).
// Banners is the version of the banner list; Inbox is null for a guest.
// No cache option: the answer carries an ETag and the browser revalidates it (304).
const pulseDataSchema = z.object({
    Banners: z.string(),
    Inbox: z.object({Cursor: z.string(), Unread: z.number()}).nullable().catch(null),
});
const pulseSchema = z.object({Data: pulseDataSchema});

export type Pulse = z.infer<typeof pulseDataSchema>;

/** The Banners version of an empty list (the first 16 hex of sha256 of nothing); a newer backend may send "". */
export const EMPTY_BANNERS_VERSION = "e3b0c44298fc1c14";

/** Whether a pulse Banners version stands for a non-empty list: only then is the list worth a request. */
export function hasBanners(version: string): boolean {
    return version !== "" && version !== EMPTY_BANNERS_VERSION;
}

// Asked for by several places of one screen at the same moment: one request.
const readPulse = readOnce(async url => {
    const response = await fetch(url, {credentials: "include", headers: {Accept: "application/json"}});
    if (!response.ok) throw new Error(`Pulse request failed: ${response.status}`);
    return pulseSchema.parse(await response.json()).Data;
});

export async function getPulse(eventID: string): Promise<Pulse> {
    const query = new URLSearchParams({site: "event"});
    if (eventID) query.set("event", eventID);
    return readPulse(`${requireApiOrigin()}/api/notifications/pulse?${query}`);
}
