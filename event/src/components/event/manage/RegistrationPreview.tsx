"use client";

import {useQuery} from "@tanstack/react-query";
import {useT} from "@/i18n/useT";
import {getManageParticipantForm, type ParticipantForm} from "@/api/manageParticipantForm";
import {getManageTeamFields} from "@/api/manageTeamFields";
import {EventLoading} from "@/components/event/EventLoading";
import {participantPreviewForm} from "@/components/event/ParticipantPreview";
import {ParticipantFormFields} from "@/components/event/ParticipantFormFields";
import {TeamCreateFields} from "@/components/event/participation/TeamCreateFields";
import {useManager} from "./ManagerShell";

// The registration as a participant meets it, from the fields the organizer saved: the person, then the team. Nothing in
// it can be pressed or filled.
// person / team: the form as it is being edited, shown instead of the saved one.
export function RegistrationPreview({registration, person: draftPerson, team: draftTeam, teamFirst = false}: {registration: 0 | 1 | 2; person?: ParticipantForm | null; team?: ParticipantForm | null; teamFirst?: boolean}) {
    const t = useT()
    const {event} = useManager();
    const eventID = event.EventID;
    const options = {retry: false, refetchOnWindowFocus: false};
    const person = useQuery({queryKey: ["event-management-participant-form", eventID], queryFn: () => getManageParticipantForm(eventID), ...options});
    const team = useQuery({queryKey: ["event-management-team-fields", eventID], queryFn: () => getManageTeamFields(eventID), enabled: event.Participation === 1, ...options});
    if (registration === 0) return <section className="event-split__card"><h2>{t("manage.registration.closedPreview")}</h2></section>;
    if (draftPerson === undefined && person.isPending) return <EventLoading event={event} compact />;
    const form = draftPerson !== undefined ? draftPerson : participantPreviewForm(person.data ?? null);
    const teamForm = draftTeam !== undefined ? draftTeam : participantPreviewForm(team.data ?? null);
    const personCard = <section className="event-split__card" inert>
            <h2>{t(registration === 1 ? "manage.registration.stepApply" : "manage.registration.title")}</h2>
            {form?.Enabled && <ParticipantFormFields form={form} answers={{}} onChange={() => {}} idPrefix="preview" />}
            <button type="button" className="ib-btn ib-btn--primary">{t(form?.Enabled ? "join.submit.action" : "join.confirm.action")}</button>
        </section>;
    const teamCard = event.Participation === 1 && <section className="event-split__card" inert>
            <h2>{t("joinPreview.team.title")}</h2>
            <TeamCreateFields name="" onName={() => {}} form={teamForm} answers={{}} onAnswer={() => {}} />
            <button type="button" className="ib-btn ib-btn--primary">{t("participation.noTeam.createAction")}</button>
        </section>;
    // The card of the fields being edited stands first.
    return teamFirst ? <>{teamCard}{personCard}</> : <>{personCard}{teamCard}</>;
}
