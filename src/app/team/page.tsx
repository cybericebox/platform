import {redirect} from "next/navigation";
import {teamRedirectHref} from "@/components/event/participation/participationModel";

// The team is a tab of “My participation” now; old links and invitations (/team?join=CODE) land there. The server
// sends the reader on, so the page shows one loader: a redirect in the browser drew a second, the route's own.
export default async function Page({searchParams}: {searchParams: Promise<Record<string, string | string[] | undefined>>}) {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(await searchParams)) {
        for (const item of [value ?? []].flat()) params.append(name, item);
    }
    redirect(teamRedirectHref(params.toString()));
}
