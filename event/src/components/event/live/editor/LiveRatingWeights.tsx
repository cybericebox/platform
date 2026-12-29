"use client";

import {savedToast} from "@/components/ui/feedback";
import { useT } from "@/i18n/useT"
import {useId, useState} from "react";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {ApiErrorCode, errorDetailCode} from "@/api/apiErrors";
import {ManageApiError} from "@/api/manage";
import {getManageStages, updateManageStage, type ManageStage} from "@/api/manageStages";
import {EventNumberInput} from "@/components/ui/EventNumberInput";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {ManageFieldLabel} from "@/components/event/manage/ManageFieldLabel";
import {partLabel} from "@/utils/partLabel";

// The weight of every part in the overall rating, set where the rating is switched on. Only with two parts or more: one
// part is the whole rating. A change of a part that has begun moves the places, so the server asks for a confirmation.
export function LiveRatingWeights({eventID, disabled}: {eventID: string; disabled: boolean}) {
    const t = useT()
    const stages = useQuery({queryKey: ["event-management-stages", eventID], queryFn: () => getManageStages(eventID), refetchOnWindowFocus: false});
    if (!stages.data || stages.data.length < 2) return null;
    return <div className="event-live-field">
        <ManageFieldLabel title={t("manage.live.rating.weights")} help={t("manage.live.rating.weightsHelp")} />
        <ul className="event-live-weights">{stages.data.map(stage => <WeightRow key={stage.ID} eventID={eventID} stage={stage} name={partLabel(stage, stages.data!)} disabled={disabled} />)}</ul>
    </div>;
}

function WeightRow({eventID, stage, name, disabled}: {eventID: string; stage: ManageStage; name: string; disabled: boolean}) {
    const t = useT()
    const queryClient = useQueryClient();
    const inputID = useId();
    const [draft, setDraft] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [asking, setAsking] = useState<number | null>(null);
    const shown = draft ?? String(stage.RatingWeight);
    const save = useMutation({
        mutationFn: (input: {weight: number; confirm: boolean}) => updateManageStage(eventID, stage.ID, {RatingWeight: input.weight, ...(input.confirm ? {ConfirmRating: true} : {})}),
        onSuccess: updated => {
            queryClient.setQueryData<ManageStage[]>(["event-management-stages", eventID], list => list?.map(item => item.ID === updated.ID ? updated : item));
            setDraft(null); setError(null); setAsking(null);
            savedToast(t, "saved.ratingWeight");
        },
        onError: (failure, input) => {
            if (failure instanceof ManageApiError && errorDetailCode(failure.code) === ApiErrorCode.RatingChangesPlaces && !input.confirm) {setAsking(input.weight); return;}
            setAsking(null);
            setError(t("manage.live.rating.saveFailed"));
        },
    });
    function commit() {
        if (draft === null) return;
        const weight = draft === "" ? Number.NaN : Number(draft);
        if (!Number.isInteger(weight) || weight < 0 || weight > 100) {setError(t("manage.live.rating.weightRange")); return;}
        if (weight === stage.RatingWeight) {setDraft(null); setError(null); return;}
        setError(null);
        save.mutate({weight, confirm: false});
    }
    return <li>
        <label htmlFor={inputID}>{name}</label>
        <EventNumberInput id={inputID} value={shown} disabled={disabled} className="event-manage-input event-live-weights__input" aria-invalid={!!error || undefined} aria-describedby={error ? `${inputID}-error` : undefined}
            onChange={setDraft} onBlur={commit} onKeyDown={event => {if (event.key === "Enter") {event.preventDefault(); commit();}}} />
        {error && <small id={`${inputID}-error`} className="event-manage-validation" role="alert">{error}</small>}
        <ConfirmDialog open={asking !== null} onCancel={() => {setAsking(null); setDraft(null);}} title={t("manage.live.rating.confirmTitle")} subject={name}
            description={t("manage.live.rating.confirmBody")} confirmLabel={t("manage.live.rating.confirm")} busyLabel={t("common.busy.saving")} busy={save.isPending}
            onConfirm={() => {if (asking !== null) save.mutate({weight: asking, confirm: true});}} />
    </li>;
}
