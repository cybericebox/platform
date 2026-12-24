"use client";

import { useT } from "@/i18n/useT"
import {useRememberedState} from "@/utils/rememberedState";

import {EventLoading} from "@/components/event/EventLoading";
import {RegistrationAnswers, useRegistrationAnswers} from "./analytics/RegistrationAnswers";
import {ExtraFieldsEditor} from "./ExtraFieldsEditor";
import {RegistrationSettings} from "./RegistrationSettings";
import {SignInCodeSetting} from "./SignInCodeSetting";
import {registrationTabFromParam, registrationTabHref, registrationTabs, type RegistrationTab} from "./registrationTabs";
import {useManager} from "./ManagerShell";
import {ManageTabs, manageTabID, manageTabPanelID} from "./ManageTabs";

export function RegistrationSection({initialTab}: {initialTab: string | undefined}) {
    const t = useT()
    const {event} = useManager();
    const teamMode = event.Participation === 1;
    const [selected, setSelected] = useRememberedState<string | undefined>(`registration ${initialTab ?? ""}`, initialTab);
    const answers = useRegistrationAnswers();
    const answered = !!answers.data?.Questions.length;
    // A link to the answers waits for them instead of opening another tab first.
    const waiting = selected === "answers" && answers.pending;
    const tab = registrationTabFromParam(selected, teamMode, answered || waiting);

    function change(value: RegistrationTab) {
        setSelected(value);
        window.history.replaceState(null, "", registrationTabHref(value));
    }

    return <div className="event-manage-registration">
        <header className="event-manage-heading"><div><h1>{t("manage.registration.title")}</h1><p>{t("manage.registration.subtitle")}</p></div></header>
        <ManageTabs idPrefix="registration" label={t("manage.registration.sections")} tabs={registrationTabs(teamMode, answered || waiting)} value={tab} onChange={change} />
        <div className="ib-tabpanel" role="tabpanel" id={manageTabPanelID("registration")} aria-labelledby={manageTabID("registration", tab)}>{tab === "answers" ? answers.data ? <RegistrationAnswers answers={answers.data} /> : <div className="event-analytics__block"><EventLoading event={event} label={t("manage.analytics.people.answers.loading")} /></div> : tab === "registration" ? <RegistrationSettings after={<div className="event-manage-settings event-manage-general"><SignInCodeSetting /></div>} /> : <ExtraFieldsEditor key={tab} scope={tab === "team-fields" ? "team" : "participant"} />}</div>
    </div>;
}
