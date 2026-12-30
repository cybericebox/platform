"use client";

import Link from "next/link";
import {useQuery} from "@tanstack/react-query";
import {ChevronRight, ClipboardList} from "lucide-react";
import {FormCard} from "@ui/page/FormPage";
import {getManageParticipantForm, type ParticipantForm} from "@/api/manageParticipantForm";
import {getManageTeamFields} from "@/api/manageTeamFields";
import {useT} from "@/i18n/useT";
import {useManager} from "./ManagerShell";
import {useHasKey} from "./managerContext";
import {isFormField} from "./participantFormEditor";

// Where the extra fields stand and whether they are asked; they are edited on their tabs, not here.
export function RegistrationFields() {
    const t = useT()
    const {event} = useManager();
    const eventID = event.EventID;
    const has = useHasKey();
    const read = has("event.forms.read");
    const teamMode = event.Participation === 1;
    const person = useQuery({queryKey: ["event-management-participant-form", eventID], queryFn: () => getManageParticipantForm(eventID), enabled: read, refetchOnWindowFocus: false});
    const team = useQuery({queryKey: ["event-management-team-fields", eventID], queryFn: () => getManageTeamFields(eventID), enabled: read && teamMode, refetchOnWindowFocus: false});
    if (!read) return null;
    const row = (href: string, label: string, form: ParticipantForm | null | undefined) => {
        const count = form ? form.Document.blocks.filter(isFormField).length : null;
        return <Link className="registration-fields__row" href={href}>
            <span>{count === null ? label : t("manage.registration.fields.count", {label, count})}</span>
            {form && <small>{t(!form.Enabled ? "manage.registration.fields.off" : form.Required ? "manage.registration.fields.required" : "manage.registration.fields.on")}</small>}
            <ChevronRight size={16} aria-hidden="true" />
        </Link>;
    };
    return <FormCard title={<><ClipboardList size={16} aria-hidden="true" />{t("manage.registration.fields.title")}</>}>
        <div>
            {row("/manage/participants/fields", t("manage.registration.tab.participantFields"), person.data)}
            {teamMode && row("/manage/teams/fields", t("manage.registration.tab.teamFields"), team.data)}
        </div>
    </FormCard>;
}
