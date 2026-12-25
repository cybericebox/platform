"use client";

import { useT } from "@/i18n/useT"
import {useState, type FormEvent} from "react";
import {keepPreviousData, useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {Search} from "lucide-react";
import {ApiErrorCode, apiErrorText} from "@/api/apiErrors";
import {ManageApiError} from "@/api/manage";
import {copyStageTeams, getStageTeams, setStageTeams, type ManageStage, type StageTeams} from "@/api/manageStages";
import {getManageTeams} from "@/api/manageTeams";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {ManageDialog} from "@/components/event/manage/invites/ManageDialog";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventButton} from "@/components/ui/EventButton";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {EventSelect} from "@/components/ui/EventSelect";
import {StageRatingPick} from "./StageRatingPick";
import {t} from "@/i18n/t";

const EVERYBODY = 0;
const CHOSEN = 1;

export const stageTeamsKey = (eventID: string, stageID: string) => ["event-management-stage-teams", eventID, stageID];
const teamListKey = (eventID: string) => ["event-management-stage-team-list", eventID];

// Every team of the event, page after page (the picker needs the whole list).
async function loadTeamNames(eventID: string): Promise<{ID: string; Name: string}[]> {
    const out: {ID: string; Name: string}[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 100; page++) {
        const result = await getManageTeams(eventID, cursor, {}, 100);
        out.push(...result.Items.map(team => ({ID: team.ID, Name: team.Name})));
        if (!result.NextCursor) break;
        cursor = result.NextCursor;
    }
    return out;
}

// Who takes part in a stage: “everybody” or the chosen teams (the others never see it open).
// «Втратять доступ: A, B, C і ще 4»: up to five names, then how many more.
function losingText(names: string[], count: number): string {
    const head = names.slice(0, 5).join(", ");
    const more = Math.max(count, names.length) - Math.min(names.length, 5);
    return t("manage.stages.teams.confirmBody", {names: more > 0 ? `${head} ${t("manage.stages.teams.confirmMore", {count: more})}` : head});
}

export function StageTeamsLine({eventID, stage, others, canRead, canEdit}: {eventID: string; stage: ManageStage; others: ManageStage[]; canRead: boolean; canEdit: boolean}) {
    const t = useT()
    const [open, setOpen] = useState(false);
    const teams = useQuery({queryKey: stageTeamsKey(eventID, stage.ID), queryFn: () => getStageTeams(eventID, stage.ID), enabled: canRead, refetchOnWindowFocus: false, placeholderData: keepPreviousData});
    if (!canRead) return null;
    if (teams.isError && !teams.data) return <EventLoadError compact message={t("manage.stages.teams.loadFailed")} error={teams.error} onRetry={() => void teams.refetch()} />;
    if (!teams.data) return <EventLoading compact />;
    return <div className="event-stage__teams">
        <span className="event-stage__teams-line">{teams.data.Mode === CHOSEN ? t("manage.stages.teams.chosenLine", {count: teams.data.Count}) : t("manage.stages.teams.everybodyLine")}</span>
        {canEdit && stage.State !== "closed" && <button type="button" className="ib-btn" onClick={() => setOpen(true)}>{t("manage.stages.teams.edit")}</button>}
        {open && <StageTeamsDialog eventID={eventID} stage={stage} others={others} current={teams.data} onClose={() => setOpen(false)} />}
    </div>;
}

function StageTeamsDialog({eventID, stage, others, current, onClose}: {eventID: string; stage: ManageStage; others: ManageStage[]; current: StageTeams; onClose: () => void}) {
    const t = useT()
    const queryClient = useQueryClient();
    const [mode, setMode] = useState(current.Mode === CHOSEN ? CHOSEN : EVERYBODY);
    const [chosen, setChosen] = useState<string[]>(() => current.Teams.map(team => team.TeamID));
    const [source, setSource] = useState("");
    const [tookPartOnly, setTookPartOnly] = useState(false);
    const [saving, setSaving] = useState(false);
    const [copying, setCopying] = useState(false);
    const [search, setSearch] = useState("");
    const [error, setError] = useState("");
    // «Оберіть хоча б одну команду» is said after a try to save, not before anything was touched.
    const [tried, setTried] = useState(false);
    // The sources of the teams (the rating, another part) are closed: the list of teams stays the main thing; one opens at a time.
    const [source_, setSourceOpen] = useState<"rating" | "copy" | null>(null);
    const [confirm, setConfirm] = useState<{names: string[]; count: number; action: "save" | "copy" | "rating"} | null>(null);
    // The teams taken from the rating wait here while the server asks for a confirmation.
    const [fromRating, setFromRating] = useState<string[]>([]);
    const list = useQuery({queryKey: teamListKey(eventID), queryFn: () => loadTeamNames(eventID), enabled: mode === CHOSEN, refetchOnWindowFocus: false});
    const sources = others.filter(item => item.ID !== stage.ID).map(item => ({value: item.ID, label: item.Name}));

    const publish = (saved: StageTeams) => queryClient.setQueryData(stageTeamsKey(eventID, stage.ID), saved);
    // The server asks for a confirmation when teams would lose a stage that is open now.
    function confirmation(failure: unknown, action: "save" | "copy" | "rating"): boolean {
        if (!(failure instanceof ManageApiError) || failure.code !== ApiErrorCode.StageTeamsConfirm) return false;
        const names = Array.isArray(failure.context?.names) ? failure.context.names.filter((name): name is string => typeof name === "string") : [];
        const count = typeof failure.context?.teams === "number" ? failure.context.teams : names.length;
        setConfirm({names, count, action});
        return true;
    }

    async function save(confirmed = false) {
        if (saving) return;
        setSaving(true);
        setError("");
        try {
            const saved = await setStageTeams(eventID, stage.ID, {Mode: mode, TeamIDs: mode === CHOSEN ? chosen : [], Confirm: confirmed});
            publish(saved);
            setConfirm(null);
            toast.success(t("manage.stages.teams.saved"));
            onClose();
        } catch (failure) {
            if (!confirmation(failure, "save")) {setConfirm(null); setError(apiErrorText(failure, t("manage.stages.teams.saveFailed")));}
        } finally {setSaving(false);}
    }

    // The teams that go on from the rating are saved at once, with the reason that says so.
    async function applyRating(teamIDs: string[], confirmed = false) {
        if (saving) return;
        setSaving(true);
        setError("");
        setFromRating(teamIDs);
        try {
            const saved = await setStageTeams(eventID, stage.ID, {Mode: CHOSEN, TeamIDs: teamIDs, Confirm: confirmed, ReasonCode: "top_of_rating"});
            publish(saved);
            setConfirm(null);
            toast.success(t("manage.stages.teams.saved"));
            onClose();
        } catch (failure) {
            if (!confirmation(failure, "rating")) {setConfirm(null); setError(apiErrorText(failure, t("manage.stages.teams.saveFailed")));}
        } finally {setSaving(false);}
    }

    async function copy(confirmed = false) {
        if (copying || !source) return;
        setCopying(true);
        setError("");
        try {
            const saved = await copyStageTeams(eventID, stage.ID, {FromPartID: source, TookPartOnly: tookPartOnly, Confirm: confirmed});
            publish(saved);
            setConfirm(null);
            toast.success(t("manage.stages.teams.saved"));
            onClose();
        } catch (failure) {
            if (!confirmation(failure, "copy")) {setConfirm(null); setError(apiErrorText(failure, t("manage.stages.teams.saveFailed")));}
        } finally {setCopying(false);}
    }

    const SEARCH_FROM = 10;
    const shown = (list.data ?? []).filter(team => team.Name.toLowerCase().includes(search.trim().toLowerCase()));
    const toggle = (id: string, on: boolean) => setChosen(items => on ? [...items, id] : items.filter(item => item !== id));
    const noneChosen = mode === CHOSEN && chosen.length === 0;
    return <ManageDialog open onOpenChange={next => {if (!next) onClose();}} title={t("manage.stages.teams.title", {name: stage.Name})} description={t("manage.stages.teams.description")} size="md"
            onSubmit={(event: FormEvent) => {event.preventDefault(); if (noneChosen) setTried(true); else void save();}}
            footer={<>
                <button type="button" className="ib-btn" onClick={onClose}>{t("common.cancel")}</button>
                <EventButton type="submit" className="ib-btn ib-btn--primary" disabled={copying} busy={saving} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton>
            </>}>
            <div className="event-stage__date-source" role="radiogroup" aria-label={t("manage.stages.teams.title", {name: stage.Name})}>
                <label><input type="radio" name="stage-teams-mode" checked={mode === EVERYBODY} onChange={() => setMode(EVERYBODY)} /><span>{t("manage.stages.teams.everybody")}</span></label>
                <label><input type="radio" name="stage-teams-mode" checked={mode === CHOSEN} onChange={() => setMode(CHOSEN)} /><span>{t("manage.stages.teams.chosen")}</span></label>
            </div>
            {mode === CHOSEN && <div className="event-stage__team-pick">
                {list.isPending ? <EventLoading compact />
                    : list.isError ? <EventLoadError compact message={t("manage.stages.teams.listFailed")} error={list.error} onRetry={() => void list.refetch()} />
                    : list.data.length === 0 ? <EmptyState compact message={t("manage.stages.teams.none")} />
                    : <>
                    {list.data.length > SEARCH_FROM && <div className="ib-input-wrap ib-input-wrap--search"><Search size={16} aria-hidden="true" />
                        <input className="ib-input" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={t("manage.stages.teams.search")} aria-label={t("manage.stages.teams.search")} autoComplete="off" /></div>}
                    <ul className="event-stage__team-list" aria-label={t("manage.stages.teams.chosen")}>
                        {shown.map(team => <li key={team.ID}><EventCheckbox checked={chosen.includes(team.ID)} onCheckedChange={on => toggle(team.ID, on)} label={team.Name} /></li>)}
                        {shown.length === 0 && <li className="event-stage__lead">{t("manage.stages.teams.noMatch")}</li>}
                    </ul></>}
                {noneChosen && tried && <p className="event-manage-validation" role="alert">{t("manage.stages.teams.noneChosen")}</p>}
                <div className="event-stage__sources" role="group" aria-label={t("manage.stages.teams.sources")}>
                    <button type="button" className="ib-btn" aria-expanded={source_ === "rating"} onClick={() => setSourceOpen(current => current === "rating" ? null : "rating")}>{t("manage.stages.rating.title")}</button>
                    {sources.length > 0 && <button type="button" className="ib-btn" aria-expanded={source_ === "copy"} onClick={() => setSourceOpen(current => current === "copy" ? null : "copy")}>{t("manage.stages.teams.copyFrom")}</button>}
                </div>
                {source_ === "rating" && <StageRatingPick eventID={eventID} stage={stage} parts={others} busy={saving} onApply={ids => void applyRating(ids)} />}
                {sources.length > 0 && source_ === "copy" && <div className="event-stage__copy">
                    <EventSelect value={source} options={sources} onValueChange={setSource} ariaLabel={t("manage.stages.teams.copyFrom")} placeholder={t("manage.stages.teams.copyFrom")} />
                    <EventCheckbox checked={tookPartOnly} onCheckedChange={setTookPartOnly} label={t("manage.stages.teams.tookPartOnly")} />
                    <EventButton className="ib-btn" disabled={!source || saving} busy={copying} busyLabel={t("common.busy.saving")} onClick={() => void copy()}>{t("manage.stages.teams.copy")}</EventButton>
                </div>}
            </div>}
            {error && <p className="event-manage-validation" role="alert">{error}</p>}
            <ConfirmDialog open={confirm !== null} tone="danger" busy={saving || copying} busyLabel={t("common.busy.saving")} onCancel={() => setConfirm(null)}
                title={t("manage.stages.teams.confirmTitle", {name: stage.Name})}
                description={confirm ? losingText(confirm.names, confirm.count) : ""}
                confirmLabel={t("manage.stages.teams.confirmAction")} onConfirm={() => void (confirm?.action === "copy" ? copy(true) : confirm?.action === "rating" ? applyRating(fromRating, true) : save(true))} />
        </ManageDialog>;
}
