"use client";

import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {extendRun, setTeamExtension, type RunState} from "@/api/manageRun";
import {getManageTeams} from "@/api/manageTeams";
import {DialogModal} from "@/components/event/DialogModal";
import {EventButton} from "@/components/ui/EventButton";
import {EventSelect} from "@/components/ui/EventSelect";
import {toastFailure} from "@/components/ui/toastApiError";
import {t} from "@/i18n/t";
import {addMinutes, hhmm} from "./nowModel";

const MINUTES = [15, 30, 60, 120];

// «Продовжити на…»: everybody, or one team with a reason. The new end is shown before it is confirmed.
export function ExtendDialog({eventID, run, onClose, onDone}: {eventID: string; run: RunState; onClose: () => void; onDone: () => void}) {
    const [minutes, setMinutes] = useState(30);
    const [who, setWho] = useState<"all" | "team">("all");
    const [teamID, setTeamID] = useState("");
    const [reason, setReason] = useState("");
    const [shift, setShift] = useState(false);
    const [busy, setBusy] = useState(false);
    const teams = useQuery({queryKey: ["event-management-extension-teams", eventID], queryFn: () => getManageTeams(eventID, null, {}, 100), enabled: who === "team", retry: false, refetchOnWindowFocus: false});
    const end = run.EndsAt!;
    const next = addMinutes(end, minutes);
    const invalid = who === "team" && (!teamID || !reason.trim());
    async function submit(event: React.FormEvent) {
        event.preventDefault();
        if (busy || invalid) return;
        setBusy(true);
        try {
            if (who === "all") await extendRun(eventID, {...(run.Part ? {PartID: run.Part.ID} : {}), Minutes: minutes, ...(run.HasFollowingParts ? {ShiftFollowing: shift} : {})});
            else await setTeamExtension(eventID, teamID, {...(run.Part ? {PartID: run.Part.ID} : {}), Until: next, Reason: reason.trim()});
            onDone();
        } catch (failure) { toastFailure(failure, t("manage.now.extendFailed")); }
        finally { setBusy(false); }
    }
    return <DialogModal open onClose={onClose} title={t("manage.now.extend")}
        footer={<><button type="button" className="ib-btn" onClick={onClose}>{t("common.cancel")}</button><EventButton type="submit" form="now-extend" className="ib-btn ib-btn--primary" disabled={invalid} busy={busy} busyLabel={t("common.busy.saving")}>{t("manage.now.extendConfirm")}</EventButton></>}>
        <form id="now-extend" className="event-now__extend" onSubmit={event => void submit(event)} noValidate>
            <div className="ib-seg" role="group" aria-label={t("manage.now.extendBy")}>{MINUTES.map(value => <button key={value} type="button" aria-pressed={minutes === value} onClick={() => setMinutes(value)}>{t(value >= 60 ? "manage.now.hours" : "manage.now.minutes", {count: value >= 60 ? value / 60 : value})}</button>)}</div>
            <EventSelect ariaLabel={t("manage.now.extendWho")} value={who} onValueChange={value => setWho(value === "team" ? "team" : "all")} options={[{value: "all", label: t("manage.now.whoAll")}, {value: "team", label: t("manage.now.whoTeam")}]} />
            {who === "team" && <>
                <EventSelect ariaLabel={t("manage.now.team")} value={teamID} onValueChange={setTeamID} placeholder={t("manage.now.team")} options={(teams.data?.Items ?? []).map(team => ({value: team.ID, label: team.Name}))} />
                <label className="event-now__reason"><span className="ib-sr">{t("manage.now.reason")}</span><input className="ib-input" value={reason} placeholder={t("manage.now.reason")} onChange={event => setReason(event.target.value)} /></label>
            </>}
            {who === "all" && run.HasFollowingParts && <label className="event-now__check"><input type="checkbox" checked={shift} onChange={event => setShift(event.target.checked)} />{t("manage.now.shiftFollowing")}</label>}
            <p className="event-now__newend">{t("manage.now.newEnd")} <span className="ib-num">{hhmm(end)}</span> → <b className="ib-num">{hhmm(next)}</b></p>
        </form>
    </DialogModal>;
}
