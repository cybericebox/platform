"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useQuery} from "@tanstack/react-query";
import {getAnalyticsParticipants, type AnalyticsParticipants, type AnalyticsQuestion} from "@/api/manageAnalyticsPeople";
import {wholeEvent} from "@/api/manageAnalytics";
import {useManager} from "@/components/event/manage/ManagerShell";
import {EmptyState} from "@/components/ui/EmptyState";
import {AnalyticsBlock, AnalyticsTableExport} from "./AnalyticsBlock";
import {AnalyticsChart} from "./AnalyticsChart";
import {bucketLabel, questionChartOption, questionHasData, questionShape} from "./peopleModel";
import {useAnalyticsAccess} from "./useAnalyticsAccess";
import "./analytics.css";
import "./people.css";

const number = () => new Intl.NumberFormat(getLocale());

// The answers of the registration form, counted per question. They are analytics of the event: only who may read its
// statistics gets them, and `data` stays undefined for everyone else.
export function useRegistrationAnswers() {
    const eventID = useManager().event.EventID;
    const access = useAnalyticsAccess(eventID);
    const allowed = access.data?.Sections === true;
    const query = useQuery({
        queryKey: ["event-analytics-participants", eventID, wholeEvent.from, wholeEvent.to],
        queryFn: () => getAnalyticsParticipants(eventID, wholeEvent),
        enabled: allowed, refetchOnWindowFocus: false,
    });
    return {data: query.data?.Answers, pending: access.isPending || (allowed && query.isPending)};
}

function QuestionCard({question, event, respondents}: {question: AnalyticsQuestion; event: ReturnType<typeof useManager>["event"]; respondents: number}) {
    const t = useT()
    const list = questionShape(question) === "list";
    const meta = t("manage.analytics.people.answers.answered", {answered: question.Answered, asked: question.Asked || respondents});
    const numeric = question.Min !== null && question.Max !== null && question.Avg !== null;
    return <article className="event-analytics-question">
        <div className="event-analytics-question__head">
            <h3>{question.Label}</h3>
            <small>{meta}{numeric && ` · ${t("manage.analytics.people.answers.range", {min: number().format(question.Min ?? 0), max: number().format(question.Max ?? 0), avg: number().format(Math.round((question.Avg ?? 0) * 100) / 100)})}`}</small>
        </div>
        {list
            ? <ul className="event-analytics-values" aria-label={question.Label}>
                {question.Buckets.length === 0 && <EmptyState picture="bars" message={question.Distinct > 0 ? t("manage.analytics.people.answers.noRepeats", {count: question.Distinct}) : t("manage.analytics.people.answers.noAnswers")} />}
                {question.Buckets.map(bucket => <li key={bucket.Label}><span>{bucketLabel(question, bucket)}</span><strong>{number().format(bucket.Count)}</strong></li>)}
            </ul>
            : <AnalyticsChart event={event} state={questionHasData(question) ? "ready" : "empty"} option={questionHasData(question) ? questionChartOption(question) : undefined} height={220} emptyPicture="columns"
                ariaLabel={question.Label} loadingLabel={t("manage.analytics.chart.loading")} errorMessage={t("manage.analytics.chart.loadFailed")} emptyMessage={t("manage.analytics.people.answers.noAnswers")} />}
    </article>;
}

export function RegistrationAnswers({answers}: {answers: AnalyticsParticipants["Answers"]}) {
    const t = useT()
    const {event} = useManager();
    return <AnalyticsBlock title={t("manage.analytics.people.answers.title")} subtitle={t("manage.analytics.people.answers.subtitle", {count: answers.Respondents})} hint={t("manage.analytics.people.answers.hint")}
        actions={<AnalyticsTableExport eventID={event.EventID} section="participants" table="answers" period={wholeEvent} />}>
        <div className="event-analytics-questions">
            {answers.Questions.map(question => <QuestionCard key={question.Key} question={question} event={event} respondents={answers.Respondents} />)}
        </div>
    </AnalyticsBlock>;
}
