"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {getOwnReports} from "@/api/participantFairplay";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {ReportDialog, reportsKey} from "./ReportDialog";

const when = (iso: string) => new Date(iso).toLocaleString(getLocale(), {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"});

// The team's own reports with their answers. Two buttons write a new one: a problem, or a disagreement with a decision.
export function FairPlayReports({eventID, canAppeal = false}: {eventID: string; canAppeal?: boolean}) {
    const t = useT()
    const [writing, setWriting] = useState<"problem" | "appeal" | null>(null);
    const query = useQuery({queryKey: reportsKey(eventID), queryFn: () => getOwnReports(eventID), retry: false, refetchOnWindowFocus: false});
    const items = query.data ?? [];
    return <section className="event-fairplay-reports" aria-labelledby="fp-reports-title">
        <div className="event-fairplay-reports__head">
            <h2 id="fp-reports-title">{t("fairplay.reports.title")}</h2>
            <div className="event-fairplay-reports__actions">
                <button type="button" className="ib-btn ib-btn--sm" onClick={() => setWriting("problem")}>{t("fairplay.report.problemButton")}</button>
                {canAppeal && <button type="button" className="ib-btn ib-btn--sm" onClick={() => setWriting("appeal")}>{t("fairplay.report.appealButton")}</button>}
            </div>
        </div>
        {query.isPending ? <EventLoading label={t("fairplay.reports.loading")} />
            : query.isError ? <EventLoadError message={t("fairplay.reports.loadFailed")} error={query.error} onRetry={() => void query.refetch()} />
            : items.length === 0 ? null
            : <ul className="event-fairplay-reports__list">{items.map(item => <li key={item.ID}>
                <p className="event-fairplay-reports__meta"><span className="ib-tag ib-tag--sm">{t(item.Kind === "appeal" ? "fairplay.report.kind.appeal" : "fairplay.report.kind.problem")}</span> {when(item.CreatedAt)}</p>
                <p>{item.Body || t("fairplay.textErased")}</p>
                {item.Status === "answered" ? <p className="event-fairplay-reports__answer"><b>{t("fairplay.reports.answer")}</b> {item.Answer || t("fairplay.textErased")}</p> : <p className="event-fairplay-reports__meta">{t("fairplay.reports.waiting")}</p>}
            </li>)}</ul>}
        {writing && <ReportDialog eventID={eventID} kind={writing} onClose={() => setWriting(null)} />}
    </section>;
}
