import {requireApiOrigin} from "@/utils/origins";

// The participant confirms a page that blocks (POST /events/{id}/pages/{slug}/confirm): nobody confirms for another person.
export async function confirmPage(eventID: string, slug: string): Promise<void> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/pages/${encodeURIComponent(slug)}/confirm`, {
        method: "POST", credentials: "include", cache: "no-store", headers: {Accept: "application/json"},
    });
    if (!response.ok) throw new Error(`Page confirmation failed: ${response.status}`);
}
