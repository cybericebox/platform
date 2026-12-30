"use client";

import {savedToast} from "@/components/ui/feedback";
import Link from "next/link";
import {useRef, useState} from "react";
import {useQueries, useQueryClient} from "@tanstack/react-query";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {Copy, ExternalLink, Eye, Link2, MonitorUp, MoreHorizontal, Pencil, SquarePen, Trash2} from "lucide-react";
import {getLiveScreenEditor, setLiveParticipantScreen, type LiveScreens, type LiveScreenSummary} from "@/api/manageLive";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {EventLoading} from "@/components/event/EventLoading";
import {PageAction} from "@/components/event/manage/PageLine";
import {BusyMark} from "@/components/ui/EventButton";
import {toastFailure} from "@/components/ui/toastApiError";
import {liveSampleResults} from "@/components/event/live/liveSample";
import {useLiveResults} from "@/components/event/live/useLiveResults";
import {getLocale} from "@/utils/language";
import {useT} from "@/i18n/useT";
import {LiveMiniature} from "./LiveMiniature";
import {LiveScreenLinksDialog} from "./LiveScreenLinksDialog";
import {useLiveScreenActions} from "./useLiveScreenActions";
import "./liveEditor.css";

const thumbnail = {width: 200, height: 112};

export const liveScreenHref = (screenID: string) => `/manage/results/screens?screen=${encodeURIComponent(screenID)}`;

// The live screens of the event: what each looks like, its state and its link; everything else is behind «⋯».
export function LiveScreenList({event, canManage, screens, onChanged, onOpen}: {
    event: PublicEventInfo; canManage: boolean; screens: LiveScreens;
    onChanged: () => void; onOpen: (screenID: string) => void;
}) {
    const t = useT()
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const [linked, setLinked] = useState<string | null>(null);
    const [openedAt] = useState(() => Date.now());
    const {results} = useLiveResults(eventID);
    const sample = !results.data?.Scoreboard.length;
    // The built-in results screen heads the list.
    const rows = [...screens.Screens].sort((a, b) => Number(b.Standard) - Number(a.Standard));
    // With a results page of their own the participants read that page, whatever screen is marked.
    const ownPage = event.ResultsPageOwn ? event.ResultsPage : undefined;
    const layouts = useQueries({queries: rows.map(screen => ({
        queryKey: ["event-live-editor", eventID, screen.ID], queryFn: () => getLiveScreenEditor(eventID, screen.ID), refetchOnWindowFocus: false,
    }))});
    // A new or copied screen opens in the editor; a removed one only leaves the list.
    const actions = useLiveScreenActions({eventID, screens: screens.Screens, onChanged: select => {
        onChanged();
        if (select && !screens.Screens.some(screen => screen.ID === select)) onOpen(select);
    }});
    const full = screens.Screens.length >= screens.Max;
    const shown = sample ? liveSampleResults(openedAt) : results.data;
    const date = new Intl.DateTimeFormat(getLocale(), {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"});

    // The mark moves at once; saves queue, and only the newest answer is taken.
    const marks = useRef({queue: Promise.resolve(), last: 0});
    function showToParticipants(screenID: string) {
        const key = ["event-live-screens", eventID];
        const turn = ++marks.current.last;
        void queryClient.cancelQueries({queryKey: key, exact: true});
        queryClient.setQueryData<LiveScreens>(key, current => current && {...current, Screens: current.Screens.map(screen => ({...screen, ShownToParticipants: screen.ID === screenID}))});
        marks.current.queue = marks.current.queue.then(async () => {
            try {
                const answer = await setLiveParticipantScreen(eventID, screenID);
                if (turn === marks.current.last) queryClient.setQueryData(key, answer);
                savedToast(t, "saved.participantScreen");
            } catch (failure) {
                toastFailure(failure, t("manage.live.screens.error"));
                if (turn === marks.current.last) await queryClient.invalidateQueries({queryKey: key, exact: true});
            }
        });
    }

    function linkNote(screen: LiveScreenSummary) {
        if (!screens.LinksVisible || !screen.Link) return null;
        const until = screen.Link.ExpiresAt;
        const expired = !!until && Date.parse(until) <= openedAt;
        return <span className={`event-live-list__link${expired ? " is-expired" : ""}`}>
            <Link2 size={14} aria-hidden="true" />
            {expired ? t("manage.live.list.linkExpired") : until ? t("manage.live.list.linkUntil", {date: date.format(new Date(until))}) : t("manage.live.list.link")}
        </span>;
    }

    return <>
        {canManage && <PageAction><div className="event-live-list__head">
            {(actions.busy === "create" || actions.busy === "duplicate") && <span className="event-live-screens__busy" role="status"><BusyMark />{t(actions.busy === "create" ? "manage.live.screens.creating" : "manage.live.screens.duplicating")}</span>}
            <button className="ib-btn ib-btn--primary" type="button" disabled={full || actions.busy !== null} onClick={actions.createNamed}>{t("manage.live.screens.create")}</button>
        </div></PageAction>}
        {actions.error && <p className="event-manage-validation" role="alert">{actions.error}</p>}
        <ul className="event-live-list" aria-label={t("manage.nav.screens")}>
            {rows.map((screen, index) => {
                const layout = layouts[index]?.data?.Published;
                return <li key={screen.ID} className="event-live-list__row">
                    <span className="event-live-list__thumb">{layout && !results.isPending
                        ? <LiveMiniature layout={layout} event={event} results={shown} sample={sample} box={thumbnail} />
                        : layouts[index]?.isError ? null : <EventLoading event={event} compact />}</span>
                    <span className="event-live-list__name">
                        <Link className="event-live-list__open" href={liveScreenHref(screen.ID)}>{screen.Name}</Link>
                        <span className="event-live-list__kind">{t(`manage.live.kind.${screen.Format}`)}</span>
                        {linkNote(screen)}
                    </span>
                    <span className="event-live-list__state">{screen.Standard && <>{t("manage.live.list.standard")} · </>}{t(!screen.Published ? "manage.live.list.draft" : screen.HasDraft ? "manage.live.list.changed" : "manage.live.list.published")}</span>
                    <span className="event-live-list__seen">
                        <span className={`event-live-list__mark${screen.ShownToParticipants ? " is-on" : ""}`}>
                            {screen.ShownToParticipants && <Eye size={14} aria-hidden="true" />}{t(screen.ShownToParticipants ? "manage.live.list.participants" : "manage.live.list.projector")}
                        </span>
                        {screen.ShownToParticipants && ownPage && <a className="ib-link event-live-list__own" href={`/${ownPage}`} target="_blank" rel="noreferrer">{t("manage.live.list.ownPage")}</a>}
                    </span>
                    <DropdownMenu.Root modal={false}>
                        <DropdownMenu.Trigger className="ib-icon-btn event-live-list__more" type="button" aria-label={t("manage.live.list.actions", {name: screen.Name})}><MoreHorizontal size={18} aria-hidden="true" /></DropdownMenu.Trigger>
                        <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox event-live-screens__menu" sideOffset={4} align="end" collisionPadding={8}>
                            {canManage && screen.Published && !screen.ShownToParticipants && <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => showToParticipants(screen.ID)}><Eye size={15} aria-hidden="true" />{t("manage.live.list.show")}</DropdownMenu.Item>}
                            <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => onOpen(screen.ID)}><SquarePen size={15} aria-hidden="true" />{t(canManage ? "manage.live.list.edit" : "manage.live.list.view")}</DropdownMenu.Item>
                            {canManage && <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => setLinked(screen.ID)}><MonitorUp size={15} aria-hidden="true" />{t("manage.live.links.open")}</DropdownMenu.Item>}
                            <DropdownMenu.Item asChild className="ib-listbox__opt"><a href={`/live?screen=${encodeURIComponent(screen.ID)}`} target="_blank" rel="noreferrer"><ExternalLink size={15} aria-hidden="true" />{t("manage.live.open")}</a></DropdownMenu.Item>
                            {canManage && <>
                                <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => actions.rename(screen)}><Pencil size={15} aria-hidden="true" />{t("manage.live.screens.rename")}</DropdownMenu.Item>
                                <DropdownMenu.Item className="ib-listbox__opt" disabled={full} onSelect={() => actions.duplicate(screen)}><Copy size={15} aria-hidden="true" />{t("manage.live.screens.duplicate")}</DropdownMenu.Item>
                                {screens.Screens.length > 1 && !screen.Standard && !screen.ShownToParticipants && <><DropdownMenu.Separator className="event-live-screens__separator" />
                                    <DropdownMenu.Item className="ib-listbox__opt event-live-screens__danger" onSelect={() => actions.remove(screen)}><Trash2 size={15} aria-hidden="true" />{t("manage.live.screens.delete")}</DropdownMenu.Item></>}
                            </>}
                        </DropdownMenu.Content></DropdownMenu.Portal>
                    </DropdownMenu.Root>
                </li>;
            })}
        </ul>
        <p className="event-live-list__note">{t(ownPage ? "manage.live.list.noteOwn" : "manage.live.list.note")}</p>
        {canManage && full && <p className="event-live-list__note">{t("manage.live.screens.full", {max: screens.Max})}</p>}
        {actions.dialogs}
        {/* The mark in the row follows what was done in the dialog. */}
        {canManage && linked && <LiveScreenLinksDialog key={linked} open event={event} screenID={linked} onClose={() => {
            setLinked(null);
            void queryClient.invalidateQueries({queryKey: ["event-live-screens", eventID], exact: true});
        }} />}
    </>;
}
