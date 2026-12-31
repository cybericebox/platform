"use client";

import {PlainNumberField} from "@ui/controls/number-field"
import {downloadedToast, savedToast} from "@/components/ui/feedback";
import { useT } from "@/i18n/useT"
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {eventVpnFileName} from "@/utils/wireguard";
import Link from "next/link";
import {NoModulesLink} from "@/components/event/manage/NoModulesLink";
import {useEffect, useState, type ReactNode, useRef} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {PageAction, PageName} from "@/components/event/manage/PageLine";
import {AlertTriangle, CalendarClock, Download, Monitor, MoreHorizontal, RotateCcw} from "lucide-react";
import {toast} from "react-hot-toast";
import {labLinkErrorMessage, useLabLink} from "@/components/event/challenges/useLabLink";
import {toastFailure} from "@/components/ui/toastApiError";
import {isOverloadOrRateLimit} from "@/api/apiErrors";
import {ManageApiError} from "@/api/manage";
import {
    TEARDOWN_DELAY_RANGE, getManageLabs, getModeratorChallengeLab, getModeratorChallenges, getModeratorVPNConfig,
    isInfrastructureNotAllowed, putManageLabsSettings, recreateStand, standErrorMessage,
    type LabRuntime, type ManageLabs, type ManageStand, type Prewarm,
} from "@/api/manageLabs";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {useSignal} from "@/utils/signals";
import {useManager} from "@/components/event/manage/ManagerShell";
import {ManageFieldHelp, ManageFieldLabel} from "@/components/event/manage/ManageFieldLabel";
import {canRecreate, labStatusLabel, labStatusTone, readinessLabel, standReasonLabel, standStatusLabel, standStatusTone, standTeamName, type StatusTone} from "@/components/event/manage/standStatus";
import {queueLineStaff, reservationLine, standQueueLabs} from "@/components/event/labLive";
import {noWebText} from "@/components/event/manage/labGateways";
import {StandDetails} from "@/components/event/manage/StandDetailDialog";
import {ExportMenu, saveList} from "@/components/event/manage/ExportMenu";
import {LiveStatus} from "@/components/event/manage/LiveStatus";
import type {PageMenuItem} from "@ui/page/PageMenu";
import {ManageDialog} from "@/components/event/manage/invites/ManageDialog";
import {t, tPlural} from "@/i18n/t";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventButton} from "@/components/ui/EventButton";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {zoneOffset} from "@/utils/dateTime";
import {shortDateTime} from "@ui/table/shortDate";
import {IndexTable} from "@ui/table/IndexTable";
import {useIndexList, type ColumnDef} from "@ui/table/useIndexList";
import {localPage, type LocalSpec} from "@ui/table/localList";
import type {FilterBag, FilterDef} from "@ui/table/filters";
import {selectStands, standFilterSpecs, standRank, teamStands} from "@/components/event/manage/standsTable";
import "@/components/event/manage/stands.css";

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
    const queue = useRef<Promise<void>>(Promise.resolve());
    const delay = edit?.delay ?? labs.TeardownDelayMinutes;
    const dirty = delay !== labs.TeardownDelayMinutes;
    useDraftDirty("lab-schedule", dirty);
    const valid = inRange(delay, TEARDOWN_DELAY_RANGE);

    // One number that stands alone: it saves itself on leaving the field or on Enter, one write after another.
    function commit() {
        if (!canManage || !dirty || !valid) return;
        const key = ["event-management-labs", eventID];
        queue.current = queue.current.then(async () => {
            try {
                queryClient.setQueryData(key, await putManageLabsSettings(eventID, {TeardownDelayMinutes: delay}));
                savedToast(t, "saved.teardownDelay");
                setEdit(current => current?.delay === delay ? null : current);
            } catch (failure) {
                toastFailure(failure, standErrorMessage(failure, t("manage.labs.schedule.saveFailed")));
                setEdit(current => current?.delay === delay ? null : current);
            }
        });
    }

    return <div className="event-stands__schedule">
        <dl className="event-stands__times">
            <div><dt>{t("manage.labs.schedule.deploy")}</dt><dd>{moment(labs.DeployAt) ?? t("manage.labs.schedule.deployPending")}</dd></div>
            <div><dt>{t("manage.labs.schedule.teardown")}</dt><dd>{moment(labs.TeardownAt) ?? t("manage.labs.schedule.teardownPending")}</dd></div>
            <div><dt>{t("manage.labs.schedule.challenges")}</dt><dd>{labs.ChallengesOpened ? t("manage.labs.schedule.challengesOpen") : t("manage.labs.schedule.challengesWaiting")}</dd></div>
        </dl>
        <div className="event-manage-field"><ManageFieldLabel htmlFor="stand-delay" title={t("manage.labs.schedule.delay")} help={`${t("manage.labs.schedule.delayHelp", TEARDOWN_DELAY_RANGE)}\n\n${t("manage.labs.schedule.deployComputed")}`} /><PlainNumberField aria-invalid={dirty && !valid || undefined} aria-describedby={dirty && !valid ? "stand-delay-error" : undefined} id="stand-delay" className="event-manage-input" min={TEARDOWN_DELAY_RANGE.min} max={TEARDOWN_DELAY_RANGE.max} value={Number.isNaN(delay) ? "" : delay} onChange={change => setEdit({delay: change.target.valueAsNumber})} onBlur={commit} onKeyDown={key => {if (key.key === "Enter") {key.preventDefault(); commit();}}} disabled={!canManage} />{dirty && !valid && <p id="stand-delay-error" className="event-manage-validation" role="alert">{t("manage.labs.schedule.invalid", {delayMin: TEARDOWN_DELAY_RANGE.min, delayMax: TEARDOWN_DELAY_RANGE.max})}</p>}</div>
    </div>;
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

    return <ManageDialog open={open} onOpenChange={next => {if (!next) onClose();}} size="md" title={t("manage.labs.moderators.title")}
        footer={<><ManageFieldHelp title={t("manage.labs.moderators.title")} help={t("manage.labs.moderators.description")} /><button className="ib-btn" type="button" onClick={onClose}>{t("common.close")}</button></>}>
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

// The moderators' row is named as their stand, not as a team.
const rowName = (stand: Parameters<typeof standTeamName>[0]) => stand.Moderators ? t("manage.labs.moderatorsStand") : standTeamName(stand);

const momentText = (value: string | null) => value ? shortDateTime(new Date(value)) : "";
const moment = (value: string | null) => value ? <time dateTime={value}>{momentText(value)}</time> : null;

// The teams' stands in the same table as every list of the panel: it arrives whole, so it is searched, filtered and paged here.
function StandsTable({eventID, canManage, items, moderators, columns, rowActions, menu, selected, onOpen, details, busy}: {
    canManage: boolean; eventID: string; items: ManageStand[]; columns: ColumnDef<ManageStand>[]; rowActions: (stand: ManageStand) => ReactNode;
    /** The moderators' own stand; `busy`: what the page is doing now, said in its head. */
    moderators: ManageStand | null; busy: ReactNode; menu: PageMenuItem[]; selected: string | null; onOpen: (stand: ManageStand) => void; details: ReactNode;
}) {
    const t = useT()
    const queryClient = useQueryClient();
    const choices = standFilterSpecs(items);
    const defs: FilterDef[] = choices.map(spec => ({key: spec.key, label: spec.label, type: "choice", ops: ["in"], uncounted: true, options: "options" in spec ? spec.options : []}));
    const spec: LocalSpec<ManageStand> = {search: rowName, sort: {
        team: rowName, status: standRank, stands: stand => stand.Labs.length, reason: stand => stand.Status === "failed" && stand.Reason ? standReasonLabel(stand.Reason) : "",
        updated: stand => stand.UpdatedAt ? Date.parse(stand.UpdatedAt) : 0,
    }};
    const key = ["event-management-labs", eventID];
    const chosenStands = (rows: ManageStand[], bag: FilterBag) => selectStands(rows, "",
        ["status", "task"].flatMap(name => bag[name]?.v.length ? [{Key: name, Op: "any" as const, Values: bag[name].v}] : []), {key: "order", desc: false});
    const list = useIndexList<ManageStand>({
        table: "event.stands", scope: eventID, columns, identity: "team", defs, defaultSort: {key: "order", dir: "asc"}, rowId: stand => stand.TeamID,
        // The page's own query keeps the stands; the table reads them from it.
        fetch: async request => {
            const all = queryClient.getQueryData<ManageLabs>(key)?.Items;
            const page = localPage(chosenStands(teamStands(all ?? items), request.bag), request, spec);
            // The moderators' stand is the first row while the search and the filters fit it; the total counts teams.
            const own = all?.find(stand => stand.Moderators) ?? moderators;
            return request.page === 1 && own && localPage(chosenStands([own], request.bag), {...request, page: 1}, spec).Items?.length
                ? {...page, Items: [own, ...(page.Items ?? [])]} : page;
        },
    });
    const updated = queryClient.getQueryState(key)?.dataUpdatedAt;
    const {reload} = list;
    useEffect(() => {if (updated) reload();}, [updated]); // eslint-disable-line react-hooks/exhaustive-deps
    // The signal and the slower asking keep the page fresh by themselves: the head says so, and the export is in its «⋯».
    const failing = !!queryClient.getQueryState(key)?.error;
    return <><PageAction>
        {busy}
        <LiveStatus freshness={{kind: "polling", seconds: 60, failing}} updatedAt={updated ?? 0} />
        <ExportMenu run={() => saveList(list, columns, "stands")} items={menu} />
    </PageAction>
    <IndexTable<ManageStand> bare list={list} columns={columns} identity="team" title={t("manage.labs.title")} rowId={stand => stand.TeamID} rowLabel={rowName} defs={defs}
        searchLabel={t("manage.labs.search")} emptyLabel={t("manage.labs.emptyFiltered")} emptyInitialLabel={t("manage.labs.empty")} errorLabel={t("manage.labs.loadFailed")} emptyAction={<NoModulesLink eventID={eventID} canManage={canManage} />}
        actionsLabel={t("manage.labs.column.actions")} actionsWidth={190} rowActions={rowActions}
        onRowClick={onOpen} current={selected ?? undefined} details={details} /></>;
}

export default function ManageLabsPage() {
    const t = useT()
    const {event, canManage} = useManager();
    const eventID = event.EventID;
    const queryClient = useQueryClient();
    // The signal says when the labs changed; what only the agent knows of them is still asked, less often.
    const signalled = useSignal(eventID, "stands", true);
    const labsQuery = useQuery({queryKey: ["event-management-labs", eventID], queryFn: () => getManageLabs(eventID), refetchOnWindowFocus: false,
        // A refused read (no stands for this event now) is not asked again every few seconds.
        refetchInterval: query => query.state.error instanceof ManageApiError && query.state.error.status === 409 || signalled ? 60_000 : 15_000, retry: (count, failure) => !isOverloadOrRateLimit(failure) && !isInfrastructureNotAllowed(failure) && count < 2});
    const [confirm, setConfirm] = useState<ManageStand | null>(null);
    const [confirmError, setConfirmError] = useState("");
    // Recreating locks only that team's button; the VPN download has its own flag.
    const [recreating, setRecreating] = useState<string[]>([]);
    const [vpnBusy, setVpnBusy] = useState(false);
    const [challengesOpen, setChallengesOpen] = useState(false);
    const [detailTeam, setDetailTeam] = useState<string | null>(null);
    const [scheduleOpen, setScheduleOpen] = useState(false);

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
        try {downloadConfig(await getModeratorVPNConfig(eventID), event.Tag); downloadedToast(t);}
        catch (failure) {toastFailure(failure, standErrorMessage(failure, t("manage.labs.vpnFailed")));}
        finally {setVpnBusy(false);}
    }

    if (labsQuery.isPending) return <EventLoading event={event} label={t("manage.labs.loading")} />;
    if (labsQuery.isError) {
        if (isInfrastructureNotAllowed(labsQuery.error)) return <div className="event-manage-settings event-stands ib-index event-table-bleed"><PageName>{t("manage.labs.title")}</PageName><section className="event-manage-section event-empty-page"><EmptyState picture="table" message={t("manage.labs.notAllowed")} /></section></div>;
        return <EventLoadError message={t("manage.labs.loadFailed")} error={labsQuery.error} onRetry={() => void labsQuery.refetch()} />;
    }
    const labs = labsQuery.data;
    // The moderators' stand stands first in the table, with its own actions; the total speaks of teams.
    const moderators = labs.Items.find(stand => stand.Moderators) ?? null;
    const items = teamStands(labs.Items);
    // A reason is said only for a stand that failed; a waiting one says its wait under the status.
    const reasonText = (stand: ManageStand) => stand.Status === "failed" && stand.Reason ? standReasonLabel(stand.Reason) : "";
    const statusCell = (stand: ManageStand) => <><StatusBadge label={standStatusLabel()[stand.Status]} tone={standStatusTone[stand.Status]} />{queueLineStaff(stand.Queue) && <small className="event-stands__queue" role="status">{queueLineStaff(stand.Queue)}{standQueueLabs(stand.Queue) > 1 ? ` ${t("manage.labs.queue.labs", {count: standQueueLabs(stand.Queue)})}` : ""}</small>}{stand.ImageWarning && <small className="event-stands__queue">{t("manage.labs.imageWarning")}</small>}{reservationLine(stand) && <small className="event-stands__queue" role="status">{reservationLine(stand)}</small>}</>;
    // “Details” is a read: the viewer opens it too (device actions inside stay with managers).
    // A team row: a failed stand has its button; the rest are behind «⋯», and the row itself opens the details.
    // The moderators' stand keeps everything but its VPN config behind «⋯».
    const rowActions = (stand: ManageStand) => {
        const tasks = stand.Moderators && canManage ? () => setChallengesOpen(true) : undefined;
        const details = stand.Status !== "not_deployed", recreate = canManage && canRecreate(stand.Status);
        if (recreate && stand.Status === "failed" && !tasks) return <button className="ib-btn" type="button" disabled={recreating.includes(stand.TeamID)} onClick={() => {setConfirmError(""); setConfirm(stand);}}><RotateCcw size={14} aria-hidden="true" />{t("manage.labs.recreate.confirm")}</button>;
        if (!details && !recreate && !tasks) return null;
        return <DropdownMenu.Root>
            <DropdownMenu.Trigger className="ib-icon-btn ib-icon-btn--sm" type="button" aria-label={t("manage.labs.rowMenu", {team: rowName(stand)})}><MoreHorizontal size={18} aria-hidden="true" /></DropdownMenu.Trigger>
            <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox" sideOffset={4} align="end" collisionPadding={16}>
                {tasks && <DropdownMenu.Item className="ib-listbox__opt" onSelect={tasks}>{t("manage.labs.challenges")}</DropdownMenu.Item>}
                {details && <DropdownMenu.Item className="ib-listbox__opt" onSelect={() => setDetailTeam(stand.TeamID)}>{t("manage.labs.detail.open")}</DropdownMenu.Item>}
                {recreate && <DropdownMenu.Item className="ib-listbox__opt" disabled={recreating.includes(stand.TeamID)} onSelect={() => {setConfirmError(""); setConfirm(stand);}}>{t("manage.labs.recreate.confirm")}</DropdownMenu.Item>}
            </DropdownMenu.Content></DropdownMenu.Portal>
        </DropdownMenu.Root>;
    };
    const columns: ColumnDef<ManageStand>[] = [
        {key: "team", label: t("manage.labs.column.team"), sort: "team", width: 300, text: rowName, cell: stand => stand.Status !== "not_deployed" ? <button type="button" className="event-stands__team" onClick={() => setDetailTeam(stand.TeamID)}>{rowName(stand)}</button> : <strong>{rowName(stand)}</strong>},
        {key: "status", label: t("manage.labs.column.status"), sort: "status", width: 220, beside: true, text: stand => standStatusLabel()[stand.Status], cell: stand => <div className="event-stands__state">{statusCell(stand)}</div>},
        {key: "stands", label: t("manage.labs.column.stands"), sort: "stands", width: 100, text: stand => String(stand.Labs.length), short: stand => t("manage.labs.labCount", {count: stand.Labs.length}), cell: stand => <span className="ib-num">{stand.Labs.length}</span>},
        {key: "reason", label: t("manage.labs.column.reason"), sort: "reason", width: 240, phone: "line", text: reasonText, cell: stand => reasonText(stand) ? <span className="event-stands__error">{reasonText(stand)}</span> : "—"},
        {key: "updated", label: t("manage.labs.column.updated", {zone: zoneOffset()}), sort: "updated", firstDesc: true, phone: "hide", width: 170, dim: true, text: stand => momentText(stand.UpdatedAt), cell: stand => moment(stand.UpdatedAt) ?? "—"},
    ];

    const chosen = labs.Items.find(stand => stand.TeamID === detailTeam) ?? null;
    const details = chosen && <StandDetails key={chosen.TeamID} eventID={eventID} teamID={chosen.TeamID} canManage={canManage} onClose={() => setDetailTeam(null)}
        facts={[standStatusLabel()[chosen.Status], chosen.UpdatedAt ? t("manage.labs.updatedShort", {time: momentText(chosen.UpdatedAt)}) : "", chosen.Generation > 0 ? t("manage.labs.generation", {count: chosen.Generation}) : ""].filter(Boolean).join(" · ")}
        actions={canManage && canRecreate(chosen.Status) ? <button className="ib-btn" type="button" disabled={recreating.includes(chosen.TeamID)} onClick={() => {setConfirmError(""); setConfirm(chosen);}}><RotateCcw size={14} aria-hidden="true" />{t("manage.labs.recreate.confirm")}</button> : undefined} />;

    return <div className="event-manage-settings event-stands ib-index event-table-bleed">
        <PageName>{t("manage.labs.title")}</PageName>
        {!labs.LaboratoriesAvailable && <div className="event-manage-notice" role="status"><AlertTriangle size={18} aria-hidden="true" />{t("manage.labs.unavailable")}</div>}
        {labs.Prewarm && labs.Prewarm.Total > 0 && <div className="event-stands__line"><PrewarmLine prewarm={labs.Prewarm} /></div>}
        <StandsTable eventID={eventID} canManage={canManage} items={items} moderators={moderators} columns={columns} rowActions={rowActions}
            busy={vpnBusy && <EventButton className="ib-btn" type="button" disabled busy busyLabel={t("manage.labs.vpnPreparing")}>{t("manage.labs.vpnConfig")}</EventButton>}
            menu={[{key: "schedule", label: t("manage.labs.schedule.menu"), icon: CalendarClock, onSelect: () => setScheduleOpen(true)},
                ...(canManage && moderators ? [{key: "vpn", label: t("manage.labs.vpnConfig"), icon: Download, disabled: vpnBusy, onSelect: () => void vpn()}] : [])]}
            selected={detailTeam} onOpen={stand => {if (stand.Status !== "not_deployed") setDetailTeam(stand.TeamID);}} details={details} />
        <ConfirmDialog open={confirm !== null} onCancel={() => {if (!confirm || !recreating.includes(confirm.TeamID)) setConfirm(null);}} tone="danger" busy={!!confirm && recreating.includes(confirm.TeamID)} error={confirmError}
            title={t("manage.labs.recreate.title")} description={t("manage.labs.recreate.description", {team: confirm ? rowName(confirm) : ""})}
            confirmLabel={t("manage.labs.recreate.confirm")} busyLabel={t("common.busy.recreating")} onConfirm={() => void recreate()} />
        <ManageDialog open={scheduleOpen} onOpenChange={setScheduleOpen} size="md" title={t("manage.labs.schedule.menu")}
            footer={<><button className="ib-btn" type="button" onClick={() => setScheduleOpen(false)}>{t("common.close")}</button></>}>
            <ScheduleSection eventID={eventID} labs={labs} canManage={canManage} />
        </ManageDialog>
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
        {unavailable > 0 && <>{warmable > 0 && " "}<Link className="event-stands__error" href="/manage/modules">{tPlural("manage.labs.prewarm.unavailable", unavailable)}</Link></>}
    </p>;
}
