"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useSessionDraftState} from "@/components/event/manage/manualDraft";

import {EventLoadError} from "@/components/event/EventLoadError";
import {EmptyState} from "@/components/ui/EmptyState";
import {useSyncExternalStore} from "react";
import Link from "next/link";
import {useQuery} from "@tanstack/react-query";
import {RequirementForm} from "@/components/event/forms/RequirementForm";
import {Lock} from "lucide-react";
import {getPendingEventForms, type PendingEventForm} from "@/api/participantEventForms";
import {useParticipantContext} from "@/components/event/ParticipantShell";
import {t} from "@/i18n/t";
import {EventLoading} from "@/components/event/EventLoading";

// «Сьогодні до 18:00», «Завтра до 18:00»; a later day is the date alone.
function deadlineText(iso: string): string {
    const date = new Date(iso), now = new Date();
    const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
    const gap = Math.round((day(date) - day(now)) / 86_400_000);
    const time = date.toLocaleTimeString(getLocale(), {hour: "2-digit", minute: "2-digit", hour12: false});
    if (gap === 0) return t("forms.deadlineToday", {time});
    if (gap === 1) return t("forms.deadlineTomorrow", {time});
    return t("forms.deadline", {date: date.toLocaleDateString(getLocale(), {day: "numeric", month: "long"})});
}

function usePhone(): boolean {
    return useSyncExternalStore(
        notify => { if (typeof matchMedia === "undefined") return () => {}; const query = matchMedia("(max-width:720px)"); query.addEventListener("change", notify); return () => query.removeEventListener("change", notify); },
        () => typeof matchMedia !== "undefined" && matchMedia("(max-width:720px)").matches,
        () => false);
}

// The one line under a form in the list: only what departs from the normal (waits, returned, late, holds access back).
function StateLine({item}: {item: PendingEventForm}) {
    const t = useT()
    const parts: string[] = [];
    if (item.State === "submitted") parts.push(t("forms.state.submitted"));
    else if (item.State === "returned") parts.push(t("forms.state.returned"));
    else parts.push(item.Form.Required ? t("forms.required") : t("forms.optional"));
    if (item.Overdue) parts.push(t("forms.state.overdue"));
    else if (item.DeadlineAt && item.State !== "submitted") parts.push(deadlineText(item.DeadlineAt));
    return <span className="event-forms-page__stateline">{item.BlocksNow && <Lock className="event-forms-page__lock" size={14} aria-label={t("forms.blocksNow")} />}{parts.join(" · ")}</span>;
}

function FormsPage() {
    const t = useT()
    const context = useParticipantContext();
    const eventID = context?.event.EventID ?? "";
    const pending = useQuery({queryKey: ["event-pending-forms", eventID], queryFn: () => getPendingEventForms(eventID), enabled: !!eventID, retry: false});
    // A link to one form (the page that says why the tasks are closed): /forms?form=<id> opens it.
    const linked = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("form");
    const [selectedID, setSelectedID] = useSessionDraftState<string | null>("form-selection", linked, {dirty: () => false});
    const phone = usePhone();
    const list = pending.data ?? [];
    // The first form that needs an answer opens at once; on a phone the list comes first (a single form opens too).
    const autoID = phone ? (list.length === 1 ? list[0].Form.ID : null) : (list.find(item => item.State !== "submitted") ?? list[0])?.Form.ID ?? null;
    const activeID = list.some(item => item.Form.ID === selectedID) ? selectedID : autoID;
    const selected = list.find(item => item.Form.ID === activeID);
    if (!context) return <div className="event-forms-page"><header><h1>{t("forms.title")}</h1></header><EmptyState picture="list" message={t("forms.participantsOnly")} action={<Link className="ib-btn ib-btn--primary" href="/join">{t("forms.toJoin")}</Link>} /></div>;
    return <div className="event-forms-page"><header><h1>{t("forms.pageTitle")}</h1></header>
        {pending.isPending ? <EventLoading event={context.event} label={t("forms.loading")} /> : pending.isError ? <EventLoadError message={t("forms.loadFailed")} error={pending.error} onRetry={() => void pending.refetch()} /> : pending.data.length === 0 ? <EmptyState picture="list" message={t("forms.emptyMessage")} /> : <div className="event-forms-page__layout">{(!phone || !selected) && <section className="event-forms-page__list" aria-label={t("forms.pageTitle")}>{pending.data.map(item => <button aria-current={activeID === item.Form.ID || undefined} className={`event-forms-page__item${activeID === item.Form.ID ? " is-selected" : ""}`} type="button" key={item.Form.ID} onClick={() => setSelectedID(item.Form.ID)}><strong>{item.Form.Title}</strong><StateLine item={item} /></button>)}</section>}
            {selected && <section className="event-forms-page__detail" aria-label={t("forms.answer")}>{phone && list.length > 1 && <button type="button" className="event-forms-page__back" onClick={() => setSelectedID(null)}>{t("forms.backToList")}</button>}<RequirementForm key={selected.Form.ID} eventID={eventID} event={context.event} item={selected} onSent={() => setSelectedID(null)} /></section>}</div>}
    </div>;
}

export default function Page() {
    return <FormsPage />;
}
