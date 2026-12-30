"use client";

import { useT } from "@/i18n/useT"
import {keepPreviousData, useQuery, useQueryClient} from "@tanstack/react-query";
import {getLiveScreenEditor, getLiveScreens} from "@/api/manageLive";
import {useRouter, useSearchParams} from "next/navigation";
import {LiveEditor} from "@/components/event/live/editor/LiveEditor";
import {liveScreenHref, LiveScreenList} from "@/components/event/live/editor/LiveScreenList";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";

// The live screens of the event: their list, and with ?screen= the editor of one of them.
export default function ManageLivePage() {
    const t = useT()
    const {event, canManage} = useManager();
    const queryClient = useQueryClient();
    const router = useRouter();
    const chosen = useSearchParams().get("screen");
    const screens = useQuery({queryKey: ["event-live-screens", event.EventID], queryFn: () => getLiveScreens(event.EventID), refetchOnWindowFocus: false, placeholderData: keepPreviousData});
    const list = screens.data?.Screens ?? [];
    // A screen that is gone leads back to the list.
    const screenID = chosen && list.some(screen => screen.ID === chosen) ? chosen : null;
    const editor = useQuery({queryKey: ["event-live-editor", event.EventID, screenID], queryFn: () => getLiveScreenEditor(event.EventID, screenID!), enabled: !!screenID, refetchOnWindowFocus: false,
        // While another screen loads, the open one stays on the page (no loader after the first load).
        placeholderData: keepPreviousData});
    const open = (next: string) => router.push(liveScreenHref(next));
    const changed = () => void queryClient.invalidateQueries({queryKey: ["event-live-screens", event.EventID], exact: true});
    if (screens.isError) return <EventLoadError message={t("manage.live.loadError")} error={screens.error} onRetry={() => void screens.refetch()} />;
    if (!screens.data) return <EventLoading event={event} label={t("manage.live.loading")} />;
    if (!screenID) return <LiveScreenList event={event} canManage={canManage} screens={screens.data} onChanged={changed} onOpen={open} />;
    if (editor.isError) return <EventLoadError message={t("manage.live.loadError")} error={editor.error} onRetry={() => void editor.refetch()} />;
    if (!editor.data) return <EventLoading event={event} label={t("manage.live.loading")} />;
    // The editor shows the screen its data belongs to.
    const shownID = editor.data.ID;
    return <LiveEditor key={`${event.EventID}:${shownID}`} event={event} canManage={canManage} data={editor.data} screenID={shownID} screens={screens.data}
        onScreenSwitch={open} onBack={() => router.push("/manage/results/screens")}
        onScreensChanged={select => {
            changed();
            if (select) open(select);
        }} />;
}
