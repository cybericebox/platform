import {t} from "@/i18n/t";

export type RegistrationTab = "registration" | "participant-fields" | "answers" | "team-fields";

// `answers`: the form has questions and the viewer may read the statistics of the event.
export function registrationTabs(teamMode: boolean, answers = false): {value: RegistrationTab; label: string}[] {
    return [
        {value: "registration", label: t("manage.registration.tab.registration")},
        {value: "participant-fields", label: t("manage.registration.tab.participantFields")},
        ...(answers ? [{value: "answers" as const, label: t("manage.registration.tab.answers")}] : []),
        ...(teamMode ? [{value: "team-fields" as const, label: t("manage.registration.tab.teamFields")}] : []),
    ];
}

// Team fields exist only in team mode (P10); an unknown tab opens registration.
export function registrationTabFromParam(tab: string | null | undefined, teamMode: boolean, answers = false): RegistrationTab {
    return registrationTabs(teamMode, answers).find(item => item.value === tab)?.value ?? "registration";
}

export function registrationTabHref(tab: RegistrationTab): string {
    return tab === "registration" ? "/manage/registration" : `/manage/registration?tab=${tab}`;
}
