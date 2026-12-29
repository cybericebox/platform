import {useQueries, useQuery, useQueryClient} from "@tanstack/react-query";
import {getNavigationPages} from "@/api/navigationPages";
import {getOwnBoard} from "@/api/participantChallenges";
import {useT} from "@/i18n/useT";
import type {AfterAgreement} from "./AgreeStrip";
import {pageAwaits} from "./BlockingPageConfirm";
import {reconcileBoard} from "./challenges/labLifecycleCache";
import {comparePageOrder} from "./content/pageNavigationOrder";
import {useParticipantContext} from "./ParticipantShell";
import {useParticipation} from "./participation/participationRules";
import {useTasksGate} from "./useTasksGate";
import {eventStarted} from "./useLiveSchedule";

// The way on from a page one has agreed with: another page that still waits, else the tasks once they are open to this
// person. Until then there is no button.
export function useAfterAgreement(eventID: string, slug: string, agreed: boolean): AfterAgreement {
    const t = useT();
    const client = useQueryClient();
    const participant = useParticipantContext();
    const enabled = agreed && !!participant;
    const started = !!participant && eventStarted(participant.event);
    const pages = useQuery({queryKey: ["event-navigation-pages", eventID, true], queryFn: () => getNavigationPages(eventID), enabled, retry: false, refetchOnWindowFocus: false});
    const others = [...(pages.data ?? [])].sort(comparePageOrder).filter(page => page.Slug !== slug);
    const asked = useQueries({queries: others.map(page => ({queryKey: ["event-page-awaits", eventID, page.Slug], queryFn: () => pageAwaits(eventID, page.Slug), enabled, retry: false, staleTime: 300_000, refetchOnWindowFocus: false}))});
    const gate = useTasksGate(eventID);
    // The board also names the pages that are not in the menu.
    const board = useQuery({queryKey: ["event-own-challenges", eventID], queryFn: async () => reconcileBoard(client, "participant", eventID, await getOwnBoard(eventID)), enabled: enabled && started && gate.open, retry: false, refetchOnWindowFocus: false});
    const may = useParticipation(eventID, enabled).data;
    if (!enabled) return null;
    const waiting = others.find((_, index) => { const state = asked[index]?.data; return !!state && !state.agreedAt; })
        ?? [...gate.items, ...board.data?.Blocking ?? []].find(item => item.Kind === "page" && item.Slug !== slug);
    if (waiting) return {href: `/${waiting.Slug}`, label: t("content.page.openNamed", {title: waiting.Title})};
    return started && may?.SeeTasks.Allowed ? {href: "/challenges", label: t("content.page.openTasks")} : null;
}
