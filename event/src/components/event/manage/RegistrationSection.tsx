"use client";

import { useT } from "@/i18n/useT"
import {useRememberedState} from "@/utils/rememberedState";

import {EventLoading} from "@/components/event/EventLoading";
import {RegistrationAnswers, useRegistrationAnswers} from "./analytics/RegistrationAnswers";
import {RegistrationFields} from "./RegistrationFields";
import {RegistrationSettings} from "./RegistrationSettings";
import {PageAction, PageName} from "./PageLine";
import {registrationTabFromParam, registrationTabHref, type RegistrationTab} from "./registrationTabs";
import {useManager} from "./ManagerShell";
import "./registration.css";

// One page, no tabs: how people join, and where the extra fields stand. The answers, once there are any, open from
// the head of the page.
export function RegistrationSection({initialTab}: {initialTab: string | undefined}) {
    const t = useT()
    const {event} = useManager();
    const [selected, setSelected] = useRememberedState<string | undefined>(`registration ${initialTab ?? ""}`, initialTab);
    const answers = useRegistrationAnswers();
    const answered = !!answers.data?.Questions.length;
    // A link to the answers waits for them instead of opening the settings first.
    const waiting = selected === "answers" && answers.pending;
    const tab = registrationTabFromParam(selected, answered || waiting);

    function change(value: RegistrationTab) {
        setSelected(value);
        window.history.replaceState(null, "", registrationTabHref(value));
    }

    return <div className="event-manage-registration">
        <PageName>{t("manage.registration.title")}</PageName>
        {tab === "answers" ? <>
            <PageAction><button className="ib-btn" type="button" onClick={() => change("registration")}>{t("common.back")}</button></PageAction>
            {answers.data ? <RegistrationAnswers answers={answers.data} /> : <div className="event-analytics__block"><EventLoading event={event} label={t("manage.analytics.people.answers.loading")} /></div>}
        </> : <>
            <RegistrationSettings actions={answered && <button className="ib-btn" type="button" onClick={() => change("answers")}>{t("manage.registration.tab.answers")}</button>}>
                <RegistrationFields />
            </RegistrationSettings>
        </>}
    </div>;
}
