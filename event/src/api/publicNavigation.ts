import {headers} from "next/headers";
import {z} from "zod";
import {apiHost} from "@/utils/origins";
import {list} from "@/api/wire";
import {fetchPublic} from "./publicFetch";
import type {NavigationPage} from "./navigationPages";

const schema = z.object({Data: list(z.object({Slug: z.string(), Title: z.string(), NavigationOrder: z.number().int()}))});

// The pages of the top bar as a visitor with no session reads them, for the first HTML. An anonymous read: a hidden
// page is not in it. Unreadable: the browser asks as before.
export async function getPublicNavigationPages(eventID: string): Promise<NavigationPage[] | undefined> {
    const host = (await headers()).get("host");
    if (!host) return undefined;
    const internal = process.env.INTERNAL_API_ORIGIN;
    try {
        const response = await fetchPublic(`${internal ?? `https://${apiHost}`}/api/events/${encodeURIComponent(eventID)}/content/pages`, {
            Accept: "application/json", Origin: `https://${host}`, ...(internal ? {Host: apiHost} : {}),
        });
        const parsed = schema.safeParse(response.body);
        return response.status === 200 && parsed.success ? parsed.data.Data : undefined;
    } catch {
        return undefined;
    }
}
