"use client";

import {useT} from "@/i18n/useT";
import {useState} from "react";
import {keepPreviousData, useQuery} from "@tanstack/react-query";
import {getStageTeams, type ManageStage} from "@/api/manageStages";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {StageTeamsDialog} from "./StageTeamsDialog";
import {stageTeamsKey} from "./stageTeamsKey";

const CHOSEN = 1;

export {stageTeamsKey};

// Who takes part in a part, in a line under it: “everybody” or the chosen teams (the others never see it open).
export function StageTeamsLine({eventID, stage, others, canRead, canEdit, quiet = false, editing, onEditing}: {eventID: string; stage: ManageStage; others: ManageStage[]; canRead: boolean; canEdit: boolean;
    /** Says nothing while everybody takes part; the dialog is then opened from outside (editing). */
    quiet?: boolean; editing?: boolean; onEditing?: (editing: boolean) => void}) {
    const t = useT()
    const [own, setOwn] = useState(false);
    const open = editing ?? own;
    const setOpen = onEditing ?? setOwn;
    const teams = useQuery({queryKey: stageTeamsKey(eventID, stage.ID), queryFn: () => getStageTeams(eventID, stage.ID), enabled: canRead, refetchOnWindowFocus: false, placeholderData: keepPreviousData});
    if (!canRead) return null;
    if (quiet && !open && teams.data?.Mode !== CHOSEN) return null;
    if (teams.isError && !teams.data) return <EventLoadError compact message={t("manage.stages.teams.loadFailed")} error={teams.error} onRetry={() => void teams.refetch()} />;
    if (!teams.data) return <EventLoading compact />;
    return <div className="event-stage__teams">
        {(!quiet || teams.data.Mode === CHOSEN) && <span className="event-stage__teams-line">{teams.data.Mode === CHOSEN ? t("manage.stages.teams.chosenLine", {count: teams.data.Count}) : t("manage.stages.teams.everybodyLine")}</span>}
        {!quiet && canEdit && stage.State !== "closed" && <button type="button" className="ib-btn" onClick={() => setOpen(true)}>{t("manage.stages.teams.edit")}</button>}
        {open && <StageTeamsDialog eventID={eventID} stage={stage} others={others} current={teams.data} onClose={() => setOpen(false)} />}
    </div>;
}

