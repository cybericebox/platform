import {z} from "zod";
import {ManageApiError} from "@/api/manage";
import {EventPageContentSchema, type EventPageContent} from "@/types/eventContent";
import {requireApiOrigin} from "@/utils/origins";

// A published page as the signed-in person may read it, asked by the browser with the session; null: none for them.
export async function getVisiblePage(eventID: string, slug: string): Promise<EventPageContent | null> {
    const api = requireApiOrigin();
    const response = await fetch(`${api}/api/events/${encodeURIComponent(eventID)}/content/pages/${encodeURIComponent(slug)}`, {
        credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new ManageApiError(response.status, undefined, undefined, undefined, response.headers.get("X-Request-ID") ?? undefined);
    const body: unknown = await response.json();
    return z.object({Data: EventPageContentSchema}).parse(body).Data;
}
