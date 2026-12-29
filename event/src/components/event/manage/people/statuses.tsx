"use client";

import {AlertCircle, Check, Clock, Lock} from "lucide-react";
import {useT} from "@/i18n/useT";
import {admissionReasons, teamAdmission, type AdmissionReason, type Person, type Team} from "./peopleModel";

export function Status({tone, icon, children}: {tone: "ok" | "warn" | "bad" | "dim"; icon?: "check" | "clock" | "alert" | "lock"; children: string}) {
    const Icon = icon === "check" ? Check : icon === "clock" ? Clock : icon === "alert" ? AlertCircle : icon === "lock" ? Lock : null;
    return <span className={`people-st people-st--${tone}`}>{Icon && <Icon size={14} aria-hidden="true" />}{children}</span>;
}

// Only what is not normal is said: a letter that failed, one still in the queue, an invitation without a letter. A letter the
// mail server took says nothing (and nothing says it was read).
export function MailStatus({person}: {person: Person}) {
    const t = useT()
    if (person.state !== "invited") return null;
    if (person.mail === "failed") return <Status tone="bad" icon="alert">{t("manage.people.mail.failed")}</Status>;
    if (person.mail === "waiting" || person.mail === "deferred") return <Status tone="dim" icon="clock">{t("manage.people.mail.waiting")}</Status>;
    if (person.mail === "skipped") return <Status tone="warn" icon="alert">{t("manage.people.mail.skipped")}</Status>;
    if (person.mail === "none") return <Status tone="warn" icon="alert">{t("manage.people.mail.none")}</Status>;
    return null;
}

// Only the departure from normal is said: a member says nothing.
export function StateStatus({person}: {person: Person}) {
    const t = useT()
    if (person.state === "member") return null;
    if (person.state === "invited") return <Status tone="warn" icon="clock">{t("manage.people.state.invited")}</Status>;
    return <Status tone="dim" icon="clock">{t("manage.people.state.application")}</Status>;
}

// An admitted team says nothing; one that is not says why, in one line, from what the server returned.
export const admissionText = (team: Team, max: number | null, t: ReturnType<typeof useT>) => {
    const admission = teamAdmission(team);
    if (admission === "admitted") return "";
    if (admission === "manual") return t("manage.people.admission.manual");
    const reason: AdmissionReason | undefined = admissionReasons(team, max)[0];
    return reason ? t(`manage.people.admission.${reason.kind}`, {count: reason.count, limit: reason.limit}) : t("manage.people.admission.not");
};

export function AdmissionStatus({team, max}: {team: Team; max: number | null}) {
    const t = useT()
    const text = admissionText(team, max, t);
    // The jury's decision about the team stands beside its admission.
    return <>{team.standing && <Status tone="warn" icon="lock">{t(`manage.people.standing.${team.standing}`)}</Status>}{text && <Status tone={teamAdmission(team) === "manual" ? "dim" : "warn"}>{text}</Status>}</>;
}
