"use client";

import { useT } from "@/i18n/useT"
import {useRef, useState} from "react";
import {useRouter} from "next/navigation";
import {useQuery} from "@tanstack/react-query";
import {getManageParticipantForm} from "@/api/manageParticipantForm";
import type {ParticipantAnswers} from "@/api/participantForm";
import type {PublicEventInfo} from "@/types/publicEventInfo";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {focusFirstInvalid} from "@/components/event/FormQuestion";
import {collectFormAnswers, ParticipantFormFields} from "@/components/event/ParticipantFormFields";
import {EventButton} from "@/components/ui/EventButton";
import {JoinDialog} from "./JoinDialog";
import {useParticipantPreview, participantPreviewForm} from "../ParticipantPreview";

// What a participant sees on /join and after it, played for the organizer. State lives in
// browser state only; the form definition is read (GET), nothing is ever written.
export function JoinPreview({event}: {event: PublicEventInfo}) {
    const t = useT()
    const preview = useParticipantPreview(event.EventID);
    const router = useRouter();
    const [answers, setAnswers] = useState<ParticipantAnswers>({});
    const [error, setError] = useState("");
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const fieldsRef = useRef<HTMLDivElement>(null);
    const teamMode = event.Participation === 1;
    const invitation = event.Registration === 0;
    const form = useQuery({queryKey: ["event-management-participant-form", event.EventID], queryFn: () => getManageParticipantForm(event.EventID), select: participantPreviewForm, retry: false, refetchOnWindowFocus: false});

    const submit = () => {
        const collected = collectFormAnswers(form.data, answers);
        if (collected.error) {
            setFieldErrors(collected.errors ?? {});
            setError(collected.errorKey ? "" : collected.error);
            requestAnimationFrame(() => focusFirstInvalid(fieldsRef.current));
            return;
        }
        setFieldErrors({});
        setError("");
        preview.update({status: 2, answers: collected.answers});
    };


    // The demonstration's registration: the window as a guest meets it; it ends approved, the way goes on.
    return <JoinDialog outcome={preview.state?.status ? "approved" : undefined} teamMode={teamMode} onClose={() => router.push("/")}>
            {form.isPending ? <EventLoading event={event} label={t("join.loading")} />
                : form.isError ? <EventLoadError message={t("join.loadFailed")} error={form.error} onRetry={() => void form.refetch()} />
                : <>
                    {invitation && <p>{t("invite.acceptHint")}</p>}
                    {form.data?.Enabled && <div ref={fieldsRef}><ParticipantFormFields form={form.data} answers={answers} onChange={setAnswers} errors={fieldErrors} /></div>}
                    {error && <p className="event-join-error" role="alert">{error}</p>}
                    <EventButton className="ib-btn ib-btn--primary" type="button" onClick={submit}>{invitation ? t("invite.accept") : t(form.data?.Enabled ? "join.submit.action" : "join.confirm.action")}</EventButton>
                </>}
    </JoinDialog>;
}
