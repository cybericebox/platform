"use client";

import {useQuery} from "@tanstack/react-query";
import {getManagePages} from "@/api/manage";
import {getPageGate} from "@/api/managePageGates";
import type {BoardBlocking} from "@/api/participantChallenges";
import {useT} from "@/i18n/useT";
import {AgreeStrip} from "./AgreeStrip";
import {useParticipantPreview} from "./ParticipantPreview";

// The pages of the event that ask for an agreement, as the demonstration meets them: the gates are the event's own,
// the agreement is kept with the demonstration only.
export function useDemoGates(eventID: string, enabled: boolean) {
    const gates = useQuery({
        queryKey: ["event-demo-gates", eventID], enabled, retry: false, refetchOnWindowFocus: false,
        // The demonstration follows a setting changed a moment ago: it is read again whenever a page of it opens.
        staleTime: 0, refetchOnMount: "always",
        queryFn: async () => {
            const pages = (await getManagePages(eventID)).filter(page => page.PublishedAt);
            const found = await Promise.all(pages.map(async page => ({page, gate: await getPageGate(eventID, page.ID)})));
            return found.filter(item => item.gate.Blocks.length > 0);
        },
    });
    return {items: gates.data ?? [], pending: enabled && gates.isPending};
}

// What still keeps something closed in the demonstration, and whether that is known yet.
export function useDemoTasksGate(eventID: string): {items: BoardBlocking[]; pending: boolean} {
    const preview = useParticipantPreview(eventID);
    const gates = useDemoGates(eventID, preview.active);
    return {pending: gates.pending, items: gates.items.filter(({page}) => !preview.state?.agreed?.[page.Slug])
        .map(({page, gate}) => ({Kind: "page" as const, ID: page.ID, Slug: page.Slug, Title: page.Title, Blocks: gate.Blocks}))};
}

export const useDemoBlocking = (eventID: string): BoardBlocking[] => useDemoTasksGate(eventID).items;

export function DemoPageConfirm({eventID, slug}: {eventID: string; slug: string}) {
    const t = useT();
    const preview = useParticipantPreview(eventID);
    const gates = useDemoGates(eventID, preview.active).items;
    const found = gates.find(({page}) => page.Slug === slug);
    if (!found || !preview.state || preview.state.status !== 2) return null;
    const {gate} = found;
    // The way on, as for a participant: another page that still waits, else the tasks.
    const waiting = gates.find(({page}) => page.Slug !== slug && !preview.state!.agreed?.[page.Slug]);
    const next = waiting ? {href: `/${waiting.page.Slug}`, label: t("content.page.openNamed", {title: waiting.page.Title})}
        : {href: "/challenges", label: t("content.page.openTasks")};
    return <AgreeStrip align={gate.AgreeAlign} label={gate.AgreeText} agreedLabel={gate.AgreedText} agreedAt={preview.state.agreed?.[slug]} next={next}
        onAgree={() => preview.update({agreed: {...preview.state!.agreed, [slug]: new Date().toISOString()}})} />;
}
