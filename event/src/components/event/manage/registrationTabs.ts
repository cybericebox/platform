// The registration page is its settings; the answers to the questions open from its head.
export type RegistrationTab = "registration" | "answers";

// `answers`: the form has questions and the viewer may read the statistics of the event.
export function registrationTabFromParam(tab: string | null | undefined, answers: boolean): RegistrationTab {
    return tab === "answers" && answers ? "answers" : "registration";
}

export function registrationTabHref(tab: RegistrationTab): string {
    return tab === "registration" ? "/manage/registration" : `/manage/registration?tab=${tab}`;
}
