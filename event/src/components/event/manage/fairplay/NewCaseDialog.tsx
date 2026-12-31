"use client";

import {useId, useState, type FormEvent} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {MAX_FAIRPLAY_REASON, fairplayError, getCaseTeams, openCase, type CaseTask} from "@/api/manageFairplay";
import {ManageApiError} from "@/api/manage";
import {DialogModal} from "@/components/event/DialogModal";
import {EventButton} from "@/components/ui/EventButton";
import {EventSelect} from "@/components/ui/EventSelect";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {useManager} from "@/components/event/manage/ManagerShell";
import {useT} from "@/i18n/useT";

const noTask = "none";
const anyModule = "any";

// «Додати запис»: a case a person writes down about a team of the event.
export function NewCaseDialog({tasks, onClose, onAdded}: {tasks: CaseTask[]; onClose: () => void; onAdded: (caseID: string) => void}) {
    const t = useT();
    const id = useId();
    const {event} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const teams = useQuery({queryKey: ["event-fairplay-teams", eventID], queryFn: () => getCaseTeams(eventID), retry: false, refetchOnWindowFocus: false});
    const [teamID, setTeamID] = useState("");
    const [taskID, setTaskID] = useState(noTask);
    // The module only narrows the tasks: a case names a task, not its module.
    const [moduleID, setModuleID] = useState(anyModule);
    const modules = [...new Map(tasks.filter(task => task.ModuleID).map(task => [task.ModuleID, task.ModuleName]))];
    const listed = moduleID === anyModule ? tasks : tasks.filter(task => task.ModuleID === moduleID);
    function pickModule(value: string) {
        setModuleID(value);
        if (value !== anyModule && tasks.find(task => task.ID === taskID)?.ModuleID !== value) setTaskID(noTask);
    }
    function pickTask(value: string) {
        setTaskID(value);
        const own = tasks.find(task => task.ID === value)?.ModuleID;
        if (own) setModuleID(own);
    }
    const [note, setNote] = useState("");
    const [errors, setErrors] = useState<{team?: string; note?: string; form?: string}>({});
    const [busy, setBusy] = useState(false);

    async function submit(formEvent: FormEvent) {
        formEvent.preventDefault();
        if (busy) return;
        const next = {team: teamID ? undefined : t("manage.fairplay.pickTeam"), note: note.trim() ? undefined : t("manage.fairplay.noteRequired")};
        setErrors(next);
        if (next.team || next.note) return;
        setBusy(true);
        try {
            const added = await openCase(eventID, {TeamID: teamID, Note: note.trim(), ...(taskID === noTask ? {} : {ChallengeID: taskID})});
            await queryClient.invalidateQueries({queryKey: ["event-fairplay-cases", eventID]});
            onAdded(added.ID);
        } catch (failure) {
            const code = failure instanceof ManageApiError ? failure.code : undefined;
            setErrors(code === fairplayError.reason ? {note: t("manage.fairplay.noteInvalid")} : {form: t("manage.fairplay.addFailed")});
            setBusy(false);
        }
    }

    return <DialogModal open onClose={onClose} title={t("manage.fairplay.add")} footer={<>
        <button type="button" className="ib-btn" onClick={onClose}>{t("common.cancel")}</button>
        <EventButton type="submit" form={`${id}-form`} className="ib-btn ib-btn--primary" disabled={!teams.data} busy={busy} busyLabel={t("common.busy.saving")}>{t("manage.fairplay.addConfirm")}</EventButton>
    </>}>
        {teams.isError ? <EventLoadError message={t("manage.fairplay.teamsFailed")} error={teams.error} onRetry={() => void teams.refetch()} />
            : !teams.data ? <EventLoading event={event} />
            : <form method="post" id={`${id}-form`} className="event-fairplay__form" onSubmit={submit} noValidate>
                {errors.form && <p className="ib-form__error" role="alert">{errors.form}</p>}
                <div className={`ib-field${errors.team ? " is-invalid" : ""}`}><span className="ib-field__label">{t("manage.fairplay.col.team")}</span>
                    <EventSelect searchable kind="team" ariaLabel={t("manage.fairplay.col.team")} value={teamID} placeholder={t("manage.fairplay.pickTeam")} invalid={!!errors.team} describedBy={errors.team ? `${id}-team-error` : undefined}
                        options={teams.data.map(team => ({value: team.ID, label: team.Name}))} onValueChange={value => {setTeamID(value); setErrors({});}} />
                    {errors.team && <p className="ib-field__error" id={`${id}-team-error`} role="alert">{errors.team}</p>}</div>
                <div className="ib-field"><span className="ib-field__label">{t("manage.fairplay.module")}</span>
                    <EventSelect searchable kind="task" ariaLabel={t("manage.fairplay.module")} value={moduleID} options={[{value: anyModule, label: t("manage.fairplay.anyModule")}, ...modules.map(([value, label]) => ({value, label}))]} onValueChange={pickModule} /></div>
                <div className="ib-field"><span className="ib-field__label">{t("manage.fairplay.col.task")}</span>
                    <EventSelect searchable kind="task" ariaLabel={t("manage.fairplay.col.task")} value={taskID} options={[{value: noTask, label: t("manage.fairplay.noTask")}, ...listed.map(task => ({value: task.ID, label: task.Name, hint: task.ModuleName || undefined}))]} onValueChange={pickTask} /></div>
                <div className={`ib-field${errors.note ? " is-invalid" : ""}`}>
                    <label className="ib-field__label" htmlFor={`${id}-note`}>{t("manage.fairplay.what")}</label>
                    <textarea id={`${id}-note`} className="ib-input" rows={3} maxLength={MAX_FAIRPLAY_REASON} value={note} aria-invalid={!!errors.note} aria-describedby={errors.note ? `${id}-note-error` : undefined} onChange={change => {setNote(change.target.value); setErrors({});}} />
                    {errors.note && <p className="ib-field__error" id={`${id}-note-error`} role="alert">{errors.note}</p>}
                </div>
            </form>}
    </DialogModal>;
}
