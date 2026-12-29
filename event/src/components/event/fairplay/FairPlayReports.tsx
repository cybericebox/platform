"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Flag, Scale} from "lucide-react";
import {getOwnReports} from "@/api/participantFairplay";
import {EventLoadError} from "@/components/event/EventLoadError";
import {Card} from "@/components/event/participation/participationBlocks";
import {IconAction} from "@/components/event/participation/IconAction";
import {ReportDialog, reportsKey} from "./ReportDialog";
import {useParticipantPreview} from "@/components/event/ParticipantPreview";

const when = (iso: string) => new Date(iso).toLocaleString(getLocale(), {day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"});

// The team's own reports with their answers, and the two ways to write to the organizers: a problem, or a
// disagreement with a decision.
export function FairPlayReports({eventID, canAppeal = false}: {eventID: string; canAppeal?: boolean}) {
    const t = useT()
    const demo = useParticipantPreview(eventID);
    // The demonstration shows what was written in it and asks the server for nothing.
    const query = useQuery({queryKey: reportsKey(eventID), queryFn: () => getOwnReports(eventID), enabled: !demo.active, retry: false, refetchOnWindowFocus: false});
    const [writing, setWriting] = useState<"problem" | "appeal" | null>(null);
    const items = demo.active ? (demo.state?.reports ?? []).map((item, index) => ({...item, ID: String(index), Status: "open" as const, Answer: ""})).reverse() : query.data ?? [];
    if (!demo.active && query.isPending) return null;
    const actions = <>
        <IconAction label={t("fairplay.report.problemButton")} icon={<Flag size={18} aria-hidden="true" />} onClick={() => setWriting("problem")} />
        {canAppeal && <IconAction label={t("fairplay.report.appealButton")} icon={<Scale size={18} aria-hidden="true" />} onClick={() => setWriting("appeal")} />}
    </>;
    const quiet = !query.isError && items.length === 0;
    return <Card title={t("participation.my.reports")} note={items.length || undefined} actions={quiet ? undefined : actions}>
        {query.isError ? <EventLoadError compact message={t("fairplay.reports.loadFailed")} error={query.error} onRetry={() => void query.refetch()} />
            : quiet ? <div className="event-pp-quiet"><span>{t("participation.my.noReports")}</span>{actions}</div>
                : <ul className="event-fairplay-reports__list">{items.map(item => <li key={item.ID}>
                    <p className="event-fairplay-reports__meta"><span className="ib-tag ib-tag--sm">{t(item.Kind === "appeal" ? "fairplay.report.kind.appeal" : "fairplay.report.kind.problem")}</span> {when(item.CreatedAt)}</p>
                    <p>{item.Body || t("fairplay.textErased")}</p>
                    {item.Status === "answered" ? <p className="event-fairplay-reports__answer"><b>{t("fairplay.reports.answer")}</b> {item.Answer || t("fairplay.textErased")}</p> : <p className="event-fairplay-reports__meta">{t("fairplay.reports.waiting")}</p>}
                </li>)}</ul>}
        {writing && <ReportDialog eventID={eventID} kind={writing} onClose={() => setWriting(null)} />}
    </Card>;
}
