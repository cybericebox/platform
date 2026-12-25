"use client";

import { useT } from "@/i18n/useT"
import {useQuery} from "@tanstack/react-query";
import {getAnalyticsCommunications} from "@/api/manageAnalyticsPeople";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {useManager} from "@/components/event/manage/ManagerShell";
import {AnalyticsFunnels} from "./AnalyticsFunnels";
import {AnalyticsPage} from "./AnalyticsPage";
import {ParticipantsSections} from "./AnalyticsParticipants";
import {ReportActions, ReportSections, useReport} from "./AnalyticsReport";
import {usePrintLayout} from "./usePrintLayout";

// Invitations, registration and applications: how many went through each and how long it took.
function Funnels() {
    const {event} = useManager();
    const eventID = event.EventID;
    const query = useQuery({queryKey: ["event-analytics-communications", eventID], queryFn: () => getAnalyticsCommunications(eventID), refetchOnWindowFocus: false});
    return query.data?.Funnels ? <AnalyticsFunnels funnels={query.data.Funnels} teamMode={event.Participation === 1} /> : null;
}

// «Підсумки»: who came and where they stopped, and after the finish the places, the tasks and the export. About the
// whole event, so without the filter row.
export function AnalyticsSummary() {
    const t = useT()
    const {event} = useManager();
    const report = useReport();
    const data = report.data;
    const finished = data?.Available === true;
    usePrintLayout();

    return <AnalyticsPage title={t("manage.analytics.summary.title")} description={t("manage.analytics.summary.description")} actions={<ReportActions ready={finished} />} className={finished ? "event-report" : ""}>
        {report.isPending && <div className="event-analytics__block"><EventLoading event={event} label={t("manage.analytics.report.loading")} /></div>}
        {report.isError && !data && <div className="event-analytics__block"><EventLoadError message={t("manage.analytics.report.loadFailed")} error={report.error} onRetry={() => void report.refetch()} /></div>}
        {finished && data && <ReportSections report={data} />}
        {!report.isPending && <>
            <ParticipantsSections tiles={!finished} />
            <Funnels />
        </>}
    </AnalyticsPage>;
}
