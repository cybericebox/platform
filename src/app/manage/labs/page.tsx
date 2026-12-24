"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {eventVpnFileName} from "@/utils/wireguard";
import Link from "next/link";
import {Fragment, useState, type FormEvent, type ReactNode} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {AlertTriangle, ChevronDown, Download, Layers, ListChecks, Monitor, RotateCcw} from "lucide-react";
import {toast} from "react-hot-toast";
import {labLinkErrorMessage, useLabLink} from "@/components/event/challenges/useLabLink";
import {toastFailure} from "@/components/ui/toastApiError";
import {isOverloadOrRateLimit} from "@/api/apiErrors";
import {
    TEARDOWN_DELAY_RANGE, getManageLabs, getModeratorChallengeLab, getModeratorChallenges, getModeratorVPNConfig,
    isInfrastructureNotAllowed, putManageLabsSettings, recreateStand, standErrorMessage,
    type LabRuntime, type ManageLabs, type ManageStand, type Prewarm,
} from "@/api/manageLabs";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {useManager} from "@/components/event/manage/ManagerShell";
import {ManageFieldLabel} from "@/components/event/manage/ManageFieldLabel";
import {canRecreate, labStatusLabel, labStatusTone, orderStands, readinessLabel, standReasonLabel, standStatusLabel, standStatusTone, standTeamName, type StatusTone} from "@/components/event/manage/standStatus";
import {queueLineStaff, reservationLine, standQueueLabs} from "@/components/event/labLive";
import {noWebText} from "@/components/event/manage/labGateways";
import {StandDetailDialog} from "@/components/event/manage/StandDetailDialog";
import {ManageDialog} from "@/components/event/manage/invites/ManageDialog";
import { tPlural } from "@/i18n/t";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventButton} from "@/components/ui/EventButton";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {zoneOffset} from "@/utils/dateTime";
import {ManageTable} from "@/components/event/manage/ManageTable";
import {SortHeader, TableToolbar} from "@/components/event/manage/TableFilters";
import {useTableState} from "@/components/event/manage/useTableState";
import {selectStands, standFilterSpecs} from "@/components/event/manage/standsTable";
import type {PublicEventInfo} from "@/types/publicEventInfo";
import "@/components/event/manage/stands.css";

const timeFormat = () => new Intl.DateTimeFormat(getLocale(), {dateStyle: "medium", timeStyle: "short"});
const formatTime = (value: string | null) => value ? timeFormat().format(new Date(value)) : null;
function StatusBadge({label, tone}: {label: string; tone: StatusTone}) {
    return <span className={`event-stands__status is-${tone}`}>{label}</span>;
}

function downloadConfig(config: string, eventTag: string) {
    const url = URL.createObjectURL(new Blob([config], {type: "text/plain"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = eventVpnFileName(eventTag);
    link.click();
    URL.revokeObjectURL(url);
}

function inRange(value: number, range: {min: number; max: number}): boolean {
    return Number.isInteger(value) && value >= range.min && value <= range.max;
}

function ScheduleSection({eventID, labs, canManage}: {eventID: string; labs: ManageLabs; canManage: boolean}) {
    const t = useT()
    const queryClient = useQueryClient();
    const [edit, setEdit] = useSessionDraftState<{delay: number} | null>("lab-schedule", null);
    const [saving, setSaving] = useState(false);
    const delay = edit?.delay ?? labs.TeardownDelayMinutes;
    const dirty = delay !== labs.TeardownDelayMinutes;
    useDraftDirty("lab-schedule", dirty);
    const valid = inRange(delay, TEARDOWN_DELAY_RANGE);

    async function save(submitEvent: FormEvent<HTMLFormElement>) {
        submitEvent.preventDefault();
        if (!canManage || !dirty || !valid || saving) return;
        setSaving(true);
        try {
            queryClient.setQueryData(["event-management-labs", eventID], await putManageLabsSettings(eventID, {TeardownDelayMinutes: delay}));
            setEdit(current => current?.delay === delay ? null : current);
            toast.success(t("manage.labs.schedule.saved"));
        } catch (failure) {toastFailure(failure, standErrorMessage(failure, t("manage.labs.schedule.saveFailed")));}
        finally {setSaving(false);}
    }

    return <form className="event-manage-section event-stands__schedule" onSubmit={save}>
        <dl className="event-stands__times">
            <div><dt>{t("manage.labs.schedule.deploy")}</dt><dd>{formatTime(labs.DeployAt) ?? t("manage.labs.schedule.deployPending")}</dd></div>
            <div><dt>{t("manage.labs.schedule.teardown")}</dt><dd>{formatTime(labs.TeardownAt) ?? t("manage.labs.schedule.teardownPending")}</dd></div>
            <div><dt>{t("manage.labs.schedule.challenges")}</dt><dd>{labs.ChallengesOpened ? t("manage.labs.schedule.challengesOpen") : t("manage.labs.schedule.challengesWaiting")}</dd></div>
        </dl>
        <p className="event-stands__note">{t("manage.labs.schedule.deployComputed")}</p>
        <div className="event-manage-field"><ManageFieldLabel htmlFor="stand-delay" title={t("manage.labs.schedule.delay")} help={t("manage.labs.schedule.delayHelp", TEARDOWN_DELAY_RANGE)} /><input aria-invalid={dirty && !valid || undefined} aria-describedby={dirty && !valid ? "stand-delay-error" : undefined} id="stand-delay" className="event-manage-input" type="number" min={TEARDOWN_DELAY_RANGE.min} max={TEARDOWN_DELAY_RANGE.max} value={Number.isNaN(delay) ? "" : delay} onChange={change => setEdit({delay: change.target.valueAsNumber})} disabled={!canManage} />{dirty && !valid && <p id="stand-delay-error" className="event-manage-validation" role="alert">{t("manage.labs.schedule.invalid", {delayMin: TEARDOWN_DELAY_RANGE.min, delayMax: TEARDOWN_DELAY_RANGE.max})}</p>}</div>
        {canManage && <div className="event-manage-section__actions"><button className="ib-btn" style={{visibility: dirty || saving ? undefined : "hidden"}} type="button" disabled={saving || !dirty} onClick={() => setEdit(null)}>{t("common.cancel")}</button><EventButton saveDirty={dirty} className="ib-btn ib-btn--primary" type="submit" disabled={saving || !valid} busy={saving} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton></div>}
    </form>;
}

// A screen is never a bare link: it opens with a grant asked for on the click.
function ModeratorScreen({eventID, challengeID, device, ready}: {eventID: string; challengeID: string; device: string; ready: boolean}) {
    const t = useT()
    const link = useLabLink(eventID, challengeID, true);
    if (!ready) return <span role="status">{t("challenges.machines.starting")}</span>;
    return <>
        <EventButton className="ib-btn ib-btn--sm" type="button" busy={link.state.status === "pending"} busyLabel={t("challenges.machines.opening")} onClick={() => link.open(device, 0, undefined, true)}><Monitor size={14} aria-hidden="true" />{t("challenges.machines.screen")}</EventButton>
        {link.state.status === "error" && <small className="event-stands__error" role="alert">{labLinkErrorMessage(link.state.error, true)}</small>}
    </>;
}

function ModeratorChallengesDialog({eventID, open, onClose}: {eventID: string; open: boolean; onClose: () => void}) {
    const t = useT()
    const challenges = useQuery({queryKey: ["event-management-labs-moderator-challenges", eventID], queryFn: () => getModeratorChallenges(eventID), enabled: open, refetchOnWindowFocus: false});
    const [runtime, setRuntime] = useState<Record<string, LabRuntime | "loading" | "error">>({});

    async function loadLab(challengeID: string) {
        setRuntime(current => ({...current, [challengeID]: "loading"}));
        try {
            const value = await getModeratorChallengeLab(eventID, challengeID);
            setRuntime(current => ({...current, [challengeID]: value}));
        } catch {setRuntime(current => ({...current, [challengeID]: "error"}));}
    }

    return <ManageDialog open={open} onOpenChange={next => {if (!next) onClose();}} size="md" title={t("manage.labs.moderators.title")} description={t("manage.labs.moderators.description")}
        footer={<button className="ib-btn" type="button" onClick={onClose}>{t("common.close")}</button>}>
        {challenges.isPending ? <EventLoading compact />
            : challenges.isError ? <EventLoadError compact message={standErrorMessage(challenges.error, t("manage.labs.moderators.loadFailed"))} error={challenges.error} onRetry={() => void challenges.refetch()} />
            : challenges.data.length === 0 ? <EmptyState picture="list" message={t("manage.labs.moderators.empty")} />
            : <ul className="event-stands__challenges">{challenges.data.map(challenge => {
                const lab = runtime[challenge.ChallengeID];
                return <li key={challenge.ChallengeID}>
                    <div className="event-stands__challenge-head"><strong>{challenge.Name || challenge.ChallengeID.slice(0, 8)}</strong><small>{readinessLabel()[challenge.Readiness]}</small></div>
                    {challenge.Lab ? <div className="event-stands__challenge-lab"><StatusBadge label={labStatusLabel()[challenge.Lab.Status]} tone={labStatusTone[challenge.Lab.Status]} />{challenge.Lab.Status === "ready" && lab === undefined && <button className="ib-btn ib-btn--sm" type="button" onClick={() => void loadLab(challenge.ChallengeID)}>{t("manage.labs.moderators.showAddresses")}</button>}</div> : <small className="event-participants-table__dim">{t("manage.labs.moderators.noLab")}</small>}
                    {lab === "loading" && <EventLoading compact label={t("manage.labs.moderators.addressesLoading")} />}
                    {lab === "error" && <small className="event-stands__error">{t("manage.labs.moderators.labFailed")} <button className="ib-btn ib-btn--sm" type="button" onClick={() => void loadLab(challenge.ChallengeID)}>{t("common.retry")}</button></small>}
                    {lab && typeof lab === "object" && (lab.Access.length === 0 ? <small className="event-participants-table__dim">{noWebText(lab.Gateways)}</small> : <ul className="event-stands__access">{lab.Access.map(entry => <li key={`${entry.Device}-${entry.Protocol}-${entry.Port}`}><span>{entry.Protocol === "terminal" ? t("manage.labs.moderators.accessTerminal", {device: entry.Device}) : entry.Protocol === "vnc" ? t("manage.labs.moderators.accessScreen", {device: entry.Device}) : `${entry.Device}:${entry.Port}`}</span>{entry.Protocol === "vnc" ? <ModeratorScreen eventID={eventID} challengeID={challenge.ChallengeID} device={entry.Device} ready={!!entry.URL} /> : entry.URL ? <a href={entry.URL} target="_blank" rel="noreferrer">{entry.URL}</a> : <span>{entry.Protocol}</span>}</li>)}</ul>)}
                </li>;
            })}</ul>}
    </ManageDialog>;
}

function StandsTable({event, items, expanded, row, detail}: {event: PublicEventInfo; items: ManageStand[]; expanded: string | null; row: (stand: ManageStand) => ReactNode; detail: (stand: ManageStand, open: boolean) => ReactNode}) {
    const t = useT()
    const specs = standFilterSpecs(items);
    const table = useTableState(specs, {key: "order", desc: false});
    const rows = selectStands(items, table.debounced, table.appliedFilters, table.sort);
    const head = (key: string, label: string) => <SortHeader columnKey={key} label={label} sort={table.sort} onSort={table.setSort} />;
    return <ManageTable cards fit event={event} state={rows.length === 0 ? "empty" : "ready"} label={t("manage.labs.title")} loadingLabel={t("manage.labs.loading")} errorMessage={t("manage.labs.loadFailed")} onRetry={() => {}}
        emptyMessage={table.filtered && items.length > 0 ? t("manage.labs.emptyFiltered") : t("manage.labs.empty")} emptyPicture={table.filtered && items.length > 0 ? "search" : "table"} onReset={table.filtered && items.length > 0 ? table.reset : undefined}
        toolbar={<TableToolbar table={table} specs={specs} searchLabel={t("manage.labs.search")} />}
        head={<tr>{head("team", t("manage.labs.column.team"))}{head("status", t("manage.labs.column.status"))}{head("updated", t("manage.labs.column.updated", {zone: zoneOffset()}))}{head("reason", t("manage.labs.column.reason"))}<th scope="col" className="event-manage-table__actions-col"><span className="sr-only">{t("manage.labs.column.actions")}</span></th></tr>}>
        <tbody>{rows.map(stand => <Fragment key={stand.TeamID}>{row(stand)}{detail(stand, expanded === stand.TeamID)}</Fragment>)}</tbody>
    </ManageTable>;
}

export default function ManageLabsPage() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    const labsQuery = useQuery({queryKey: ["event-management-labs", eventID], queryFn: () => getManageLabs(eventID), refetchInterval: 15_000, refetchOnWindowFocus: false, retry: (count, failure) => !isOverloadOrRateLimit(failure) && !isInfrastructureNotAllowed(failure) && count < 2});
    const [expanded, setExpanded] = useState<string | null>(null);
    const [confirm, setConfirm] = useState<ManageStand | null>(null);
    const [confirmError, setConfirmError] = useState("");
    // Recreating locks only that team's button; the VPN download has its own flag.
    const [recreating, setRecreating] = useState<string[]>([]);
    const [vpnBusy, setVpnBusy] = useState(false);
    const [challengesOpen, setChallengesOpen] = useState(false);
    const [detailTeam, setDetailTeam] = useState<string | null>(null);

    async function recreate() {
        if (!confirm || recreating.includes(confirm.TeamID) || !canManage) return;
        const teamID = confirm.TeamID;
        setRecreating(ids => [...ids, teamID]);
        try {
            await recreateStand(eventID, confirm.TeamID);
            await queryClient.invalidateQueries({queryKey: ["event-management-labs", eventID]});
            toast.success(t("manage.labs.recreate.started"));
            setConfirm(null);
        } catch (failure) {setConfirmError(standErrorMessage(failure, t("manage.labs.recreate.failed")));}
        finally {setRecreating(ids => ids.filter(id => id !== teamID));}
    }

    async function vpn() {
        if (vpnBusy) return;
        setVpnBusy(true);
        try {downloadConfig(await getModeratorVPNConfig(eventID), event.Tag);}
        catch (failure) {toastFailure(failure, standErrorMessage(failure, t("manage.labs.vpnFailed")));}
        finally {setVpnBusy(false);}
    }

    const heading = <header className="event-manage-heading"><div><h1>{t("manage.labs.title")}</h1><p>{t("manage.labs.subtitle")}</p></div></header>;
    if (labsQuery.isPending) return <EventLoading event={event} label={t("manage.labs.loading")} />;
    if (labsQuery.isError) {
        if (isInfrastructureNotAllowed(labsQuery.error)) return <div className="event-manage-settings event-stands">{heading}<div className="event-manage-notice">{t("manage.labs.notAllowed")}</div></div>;
        return <EventLoadError message={t("manage.labs.loadFailed")} error={labsQuery.error} onRetry={() => void labsQuery.refetch()} />;
    }
    const labs = labsQuery.data;
    const ordered = orderStands(labs.Items);
    // The moderators' stand has its own tools (VPN config, Tasks): a block above the table, the table lists the teams only.
    const moderators = ordered.find(stand => stand.Moderators) ?? null;
    const items = ordered.filter(stand => !stand.Moderators);
    const reasonCell = (stand: ManageStand) => {
        const open = expanded === stand.TeamID;
        return stand.Labs.length > 0 ? <button className="event-stands__reason" type="button" aria-expanded={open} onClick={() => setExpanded(open ? null : stand.TeamID)}><span>{stand.Reason ? standReasonLabel(stand.Reason) : t("manage.labs.labCount", {count: stand.Labs.length})}</span><ChevronDown size={14} aria-hidden="true" /></button> : <span className="event-participants-table__dim">{stand.Reason ? standReasonLabel(stand.Reason) : "—"}</span>;
    };
    const statusCell = (stand: ManageStand) => <><StatusBadge label={standStatusLabel()[stand.Status]} tone={standStatusTone[stand.Status]} />{queueLineStaff(stand.Queue) && <small className="event-stands__queue" role="status">{queueLineStaff(stand.Queue)}{standQueueLabs(stand.Queue) > 1 ? ` ${t("manage.labs.queue.labs", {count: standQueueLabs(stand.Queue)})}` : ""}</small>}{stand.ImageWarning && <small className="event-stands__queue">{t("manage.labs.imageWarning")}</small>}{reservationLine(stand) && <small className="event-stands__queue" role="status">{reservationLine(stand)}</small>}</>;
    const labList = (stand: ManageStand) => <ul>{stand.Labs.map(lab => <li key={lab.ChallengeID}><span>{lab.ChallengeName || lab.ChallengeID.slice(0, 8)}</span><StatusBadge label={labStatusLabel()[lab.Status]} tone={labStatusTone[lab.Status]} />{lab.Reason && <small className="event-stands__error">{standReasonLabel(lab.Reason)}</small>}</li>)}</ul>;
    // “Details” is a read: the viewer opens it too (device actions inside stay with managers).
    const standActions = (stand: ManageStand) => <>
        {stand.Status !== "not_deployed" && <button className="ib-btn ib-btn--sm" type="button" onClick={() => setDetailTeam(stand.TeamID)}><Layers size={14} aria-hidden="true" />{t("manage.labs.detail.open")}</button>}
        {canManage && canRecreate(stand.Status) && <button className="ib-btn ib-btn--sm" type="button" disabled={recreating.includes(stand.TeamID)} onClick={() => {setConfirmError(""); setConfirm(stand);}}><RotateCcw size={14} aria-hidden="true" />{t("manage.labs.recreate.confirm")}</button>}
    </>;
    const summary = [
        {label: t("manage.labs.summary.total"), value: labs.Summary.Total}, {label: t("manage.labs.summary.ready"), value: labs.Summary.Ready},
        {label: t("manage.labs.summary.creating"), value: labs.Summary.Creating}, {label: t("manage.labs.summary.failed"), value: labs.Summary.Failed},
        {label: t("manage.labs.summary.notDeployed"), value: labs.Summary.NotDeployed}, {label: t("manage.labs.summary.removed"), value: labs.Summary.Removed},
    ];

    return <div className="event-manage-settings event-stands">
        {heading}
        {!labs.LaboratoriesAvailable && <div className="event-manage-notice" role="status"><AlertTriangle size={18} aria-hidden="true" />{t("manage.labs.unavailable")}</div>}
        <ScheduleSection key={labs.TeardownDelayMinutes} eventID={eventID} labs={labs} canManage={canManage} />
        <div className="event-stands__summary" role="status">{summary.map(entry => <div key={entry.label}><span>{entry.label}</span><strong>{entry.value}</strong></div>)}</div>
        {labs.Prewarm && labs.Prewarm.Total > 0 && <PrewarmLine prewarm={labs.Prewarm} />}
        {moderators && <section className="event-manage-section event-stands__moderators" aria-labelledby="stands-moderators-title">
            <div className="event-stands__moderators-head">
                <div className="event-participants-table__person"><h2 id="stands-moderators-title">{t("manage.labs.moderatorsStand")}</h2>{moderators.Generation > 0 && <small>{t("manage.labs.generation", {count: moderators.Generation})}</small>}</div>
                <div className="event-stands__moderators-state">{statusCell(moderators)}<span className="event-participants-table__dim">{formatTime(moderators.UpdatedAt) ?? "—"}</span>{reasonCell(moderators)}</div>
            </div>
            <div className="event-stands__actions">
                {canManage && <><EventButton className="ib-btn ib-btn--sm" type="button" busy={vpnBusy} busyLabel={t("manage.labs.vpnPreparing")} onClick={() => void vpn()}><Download size={14} aria-hidden="true" />{t("manage.labs.vpnConfig")}</EventButton><button className="ib-btn ib-btn--sm" type="button" onClick={() => setChallengesOpen(true)}><ListChecks size={14} aria-hidden="true" />{t("manage.labs.challenges")}</button></>}
                {standActions(moderators)}
            </div>
            {expanded === moderators.TeamID && <div className="event-stands__labs">{labList(moderators)}</div>}
        </section>}
        <StandsTable event={event} items={items} detail={(stand, open) => open && <tr className="event-stands__labs"><td colSpan={5}>{labList(stand)}</td></tr>}
            row={stand => <tr>
                <td><div className="event-manage-table__person"><strong>{standTeamName(stand)}</strong>{stand.Generation > 0 && <small>{t("manage.labs.generation", {count: stand.Generation})}</small>}</div></td>
                <td>{statusCell(stand)}</td>
                <td className="event-manage-table__dim">{formatTime(stand.UpdatedAt) ?? "—"}</td>
                <td>{reasonCell(stand)}</td>
                <td><div className="event-manage-table__actions event-stands__actions">{standActions(stand)}</div></td>
            </tr>} expanded={expanded} />
        <ConfirmDialog open={confirm !== null} onCancel={() => {if (!confirm || !recreating.includes(confirm.TeamID)) setConfirm(null);}} tone="danger" busy={!!confirm && recreating.includes(confirm.TeamID)} error={confirmError}
            title={t("manage.labs.recreate.title")} description={t("manage.labs.recreate.description", {team: confirm ? standTeamName(confirm) : ""})}
            confirmLabel={t("manage.labs.recreate.confirm")} busyLabel={t("common.busy.recreating")} onConfirm={() => void recreate()} />
        <StandDetailDialog eventID={eventID} teamID={detailTeam} canManage={canManage} onClose={() => setDetailTeam(null)} />
        <ModeratorChallengesDialog eventID={eventID} open={challengesOpen} onClose={() => setChallengesOpen(false)} />
    </div>;
}

/**
 * The image cache before the start: ready images of those that can be prewarmed (Done of Total − Unavailable), then
 * the unavailable ones, which are never prewarmed and whose labs will not start; they link to the tasks, where
 * each set says which image and why.
 */
function PrewarmLine({prewarm}: {prewarm: Prewarm}) {
    const t = useT()
    const unavailable = Math.min(prewarm.Unavailable, prewarm.Total);
    const warmable = prewarm.Total - unavailable;
    return <p className="event-stands__prewarm" role="status">
        {warmable > 0 && t("manage.labs.prewarm.progress", {done: prewarm.Done, total: warmable})}
        {prewarm.Failed > 0 && <span className="event-stands__error"> {t("manage.labs.prewarm.failed", {count: prewarm.Failed})}</span>}
        {unavailable > 0 && <>{warmable > 0 && " "}<Link className="event-stands__error" href="/manage/exercises">{tPlural("manage.labs.prewarm.unavailable", unavailable)}</Link></>}
    </p>;
}
