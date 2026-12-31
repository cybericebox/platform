"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useT } from "@/i18n/useT"
import {useDraftDirty, useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useParticipantPreview, participantPreviewForm} from "../ParticipantPreview";
import {getManageTeamFields} from "@/api/manageTeamFields";
import {getManageLifecycle} from "@/api/manage";
import {ApiErrorCode} from "@/api/apiErrors";
import {useNow} from "./useNow";
import {useEffect, useLayoutEffect, useRef, useState, type FormEvent} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {Copy, Crown, LogOut, Pencil, RefreshCw, Trash2, UserRoundX, MoreHorizontal} from "lucide-react";
import {IconAction} from "./IconAction";
import {IdHead, type Fact} from "./IdHead";
import {BeforeStart, type Todo} from "./BeforeStart";
import toast from "react-hot-toast";
import {toastFailure} from "@/components/ui/toastApiError";
import {type OwnTeam, type Participation} from "@/api/clientAuth";
import {
    disbandEventTeam, formEventTeam, getOwnTeamMembers, getSelfTeamFields, kickEventTeamMember, leaveEventTeam, regenerateEventTeamCode, renameEventTeam,
    TeamRole, transferEventTeamCaptain, updateOwnTeamFields, type JoinLinkExpiry, type TeamMember,
} from "@/api/eventTeams";
import type {ParticipantAnswers} from "@/api/participantForm";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import type {ParticipantEventInfo} from "@/types/participantEventInfo";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {reasonText, simulatedNeedsConfirmation, useParticipation} from "./participationRules";
import {useGuestEvent} from "@/components/event/GuestShell";
import {useParticipantContext} from "@/components/event/ParticipantShell";
import {EmptyState} from "@/components/ui/EmptyState";
import type {ParticipationStats} from "@/api/participationStats";
import {useStaffAccess} from "@/components/event/useStaffAccess";
import {EventBanner} from "@/components/event/EventBanner";
import {exceededMaximum, missingMembers} from "@/components/event/challenges/challengeBoardModel";
import {eventRoleLabel} from "@/utils/roles";
import {EventButton} from "@/components/ui/EventButton";
import {t, tPlural} from "@/i18n/t";
import {AnswersCard} from "./AnswersCard";
import {hasChangeable} from "./answersModel";
import {NoTeam} from "./NoTeam";
import {RegenerateLinkDialog} from "./TeamInvite";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {MembersCard} from "./TeamMembers";
import {eventStarted} from "@/components/event/useLiveSchedule";
import {formatNumber, SolvesTable, type BlockState} from "./participationBlocks";
import {useOwnProgress, withDone} from "./useOwnProgress";
import {changedEditableAnswers, joinLink, joinLinkValidity, rosterStatusLine} from "./participationModel";
import {errorText, TeamConfirm, useLinkCode, type Confirm} from "./participationParts";
import {useParticipationStats} from "./useParticipationStats";

// The one thing that ends a membership: to disband the team (its captain) or to leave it.
function TeamMenu({label, disbands, onSelect}: {label: string; disbands: boolean; onSelect: (button: HTMLButtonElement) => void}) {
    const t = useT()
    const trigger = useRef<HTMLButtonElement>(null);
    const Icon = disbands ? UserRoundX : LogOut;
    return <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger ref={trigger} type="button" className="ib-icon-btn" aria-label={t("participation.team.menu")}><MoreHorizontal size={18} aria-hidden="true" /></DropdownMenu.Trigger>
        <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox event-pp-menu" sideOffset={4} align="start" collisionPadding={8}>
            <DropdownMenu.Item className="ib-listbox__opt event-pp-menu__danger" onSelect={() => onSelect(trigger.current!)}><Icon size={16} aria-hidden="true" />{label}</DropdownMenu.Item>
        </DropdownMenu.Content></DropdownMenu.Portal>
    </DropdownMenu.Root>;
}

function TeamHeader({info, team, facts, startsAt, now, finished, actions, onRename, renaming, setRenaming}: {
    info: ParticipantEventInfo | null; team: OwnTeam; facts: Fact[]; startsAt?: string; now: number; finished: boolean;
    actions: React.ReactNode; onRename: (name: string) => Promise<void>; renaming: boolean; setRenaming: (value: boolean) => void;
}) {
    const t = useT()
    const [nameEdit, setName] = useSessionDraftState<string | null>("team-name", null);
    const name = nameEdit ?? team.Name;
    const [busy, setBusy] = useState(false);
    const [fieldError, setFieldError] = useState("");
    const latestName = useRef(name);
    useLayoutEffect(() => {latestName.current = name;}, [name]);
    const dirty = name.trim() !== team.Name.trim();
    useDraftDirty("team-name", dirty);
    const min = team.MinTeamSize ?? info?.MinTeamSize;
    const missing = missingMembers(team.MemberCount, min);
    const exceeded = exceededMaximum(team.MemberCount, team.MaxTeamSize ?? info?.MaxTeamSize);
    const admitted = team.Admitted !== false;
    const rename = async (submit: FormEvent) => {
        submit.preventDefault();
        if (!dirty || busy || !name.trim()) return;
        setBusy(true);
        setFieldError("");
        try { await onRename(name.trim()); if (latestName.current === name) {setName(null); setRenaming(false);} } catch (failure) {
            const code = failure && typeof failure === "object" && "code" in failure ? failure.code : undefined;
            if (code === ApiErrorCode.TeamNameInvalid || code === ApiErrorCode.TeamExists || code === ApiErrorCode.NameInvalidCharacters) setFieldError(errorText(failure, t("participation.team.renameFailed")));
        } finally { setBusy(false); }
    };
    return <>
        {!admitted && <div className="event-participation__banners ib-banner-stack"><EventBanner tone="warning" title={exceeded ? t("team.notAdmitted.over", {count: team.MemberCount, limit: exceeded}) : missing ? tPlural("team.notAdmitted.missing", missing) : t("team.notAdmitted.title")} /></div>}
        <IdHead label={t("participation.team.title")} facts={facts} startsAt={startsAt} now={now} finished={finished} line
            name={renaming
                ? <form method="post" className="event-pp-rename" onSubmit={submit => void rename(submit)}>
                    <div className="ib-field"><input className="ib-input" aria-invalid={!!fieldError || undefined} aria-describedby={fieldError ? "participant-team-name-error" : undefined} value={name} onChange={submit => {setFieldError(""); setName(submit.target.value.trim() === team.Name.trim() ? null : submit.target.value);}} minLength={3} maxLength={64} required aria-label={t("participation.team.name")} autoFocus />{fieldError && <p className="ib-field__error" id="participant-team-name-error" role="alert">{fieldError}</p>}</div>
                    <EventButton saveDirty={dirty} type="submit" className="ib-btn ib-btn--primary" busy={busy} busyLabel={t("common.busy.saving")}>{t("common.save")}</EventButton>
                    <button type="button" className="ib-btn" disabled={busy} onClick={() => setRenaming(false)}>{t("common.cancel")}</button>
                </form>
                : <><h2 className="event-pp-head__name">{team.Name}</h2>{actions}</>} />
    </>;
}

// Organizer preview: the moderators team as the server reports it (roster, stats, solves); read-only.
export function moderatorsRoster(stats: ParticipationStats): TeamMember[] {
    return stats.Team.Members.map(item => ({UserID: item.UserID, DisplayName: item.Name, Role: TeamRole.Member, Own: item.UserID === stats.Me.UserID, Pending: false}));
}

export function moderatorsTeam(stats: ParticipationStats): OwnTeam {
    return {
        ID: stats.Team.TeamID, Name: t("participation.team.moderatorsName"), MemberCount: stats.Team.Members.length, ExtraFields: {},
        JoinCode: "", JoinCodeExpiresAt: null, Role: TeamRole.Member, Admitted: true,
    };
}

function TeamSection({event, info, team, participation, rosterOpen, finished, preview, now}: {
    event: PublicEventInfo; info: ParticipantEventInfo | null; team: OwnTeam; participation: Participation | null; rosterOpen: boolean; finished: boolean; preview: boolean; now: number;
}) {
    const t = useT()
    const simulation = useParticipantPreview(event.EventID);
    const queryClient = useQueryClient();
    const members = useQuery({queryKey: ["event-team-members", event.EventID, team.ID], queryFn: () => getOwnTeamMembers(event.EventID), enabled: !preview, retry: false, refetchOnWindowFocus: false});
    // The organisers' team is kept by the event: its members change nothing of it, the server refuses.
    const organisers = !!info?.Staff;
    const fieldsForm = useQuery({queryKey: [simulation.active ? "event-management-team-fields" : "event-team-fields", event.EventID], queryFn: () => simulation.active ? getManageTeamFields(event.EventID) : getSelfTeamFields(), select: simulation.active ? participantPreviewForm : undefined, enabled: !organisers && (!preview || simulation.active), refetchOnWindowFocus: false});
    // Before the start nobody has points or solves: the page says nothing of them.
    const started = eventStarted(event) || Date.parse(event.StartTime) <= now;
    const stats = useParticipationStats(event.EventID, {preview, enabled: true});
    // The server gives no board before the start: it is not asked.
    const progress = useOwnProgress(event.EventID, started && (simulation.active || !preview));
    const lifecycle = useQuery({queryKey: ["event-management-lifecycle", event.EventID], queryFn: () => getManageLifecycle(event.EventID), enabled: simulation.active, retry: false, refetchOnWindowFocus: false});
    const [confirm, setConfirm] = useState<Confirm>(null);
    // On a screen or a stream the one showing is nobody: the demonstration names its own person.
    const ownName = t("participantPreview.member", {number: 1});
    const captain = team.Role === TeamRole.Captain;
    const [renaming, setRenaming] = useSessionDraftState("team-renaming", false, {dirty: () => false});
    // The team data is asked for before there is any: its card of dashes would only repeat that line.
    const [asked, setAsked] = useState(false);
    const openData = () => document.querySelector<HTMLButtonElement>("#team-data .event-pp-card__actions button")?.click();
    useEffect(() => {if (asked) openData();}, [asked]);
    const [regenerating, setRegenerating] = useState(false);
    // Every action follows its own server rule; a closed one says why.
    const manage = participation?.ManageTeam?.Allowed ?? rosterOpen;
    const leave = participation?.LeaveTeam?.Allowed ?? rosterOpen;
    // A formed team keeps its people: it cannot be disbanded, and leaving or being kicked is leaving the event.
    const remove = participation?.RemoveMember?.Allowed ?? rosterOpen;
    const disband = participation?.DisbandTeam?.Allowed ?? rosterOpen;
    const formed = !!team.Formed || !!participation?.TeamFormed;
    const formCap = participation?.FormTeam;
    const roster: TeamMember[] | undefined = simulation.active ? [
        {UserID: simulation.state!.userID, DisplayName: ownName, Role: team.Role, Own: true, Pending: false},
        ...Array.from({length: Math.max(0, team.MemberCount - 1)}, (_, index) => ({
            UserID: index === 0 && team.Role !== TeamRole.Captain ? team.CaptainID! : `ffffffff-ffff-4fff-8fff-${String(index + 1).padStart(12, "0")}`,
            DisplayName: t("participantPreview.member", {number: index + 2}), Role: index === 0 && team.Role !== TeamRole.Captain ? TeamRole.Captain : TeamRole.Member, Own: false, Pending: false,
        })),
    ] : preview ? (stats.stats ? moderatorsRoster(stats.stats) : undefined) : members.data;
    // Roles are reported as owner / other; only the owner is named.
    const roleLabels = preview && !simulation.active && stats.stats ? new Map(stats.stats.Team.Members.filter(item => item.Role === 0).map(item => [item.UserID, eventRoleLabel(0)])) : undefined;
    const teamFieldForm = preview && !simulation.active ? undefined : fieldsForm.data;
    const own = (!preview || simulation.active) && roster?.find(member => member.Own);
    const refresh = () => Promise.all([
        queryClient.invalidateQueries({queryKey: ["event-own-team", event.EventID]}),
        queryClient.invalidateQueries({queryKey: ["event-team-members", event.EventID]}),
        queryClient.invalidateQueries({queryKey: ["event-participant-info", event.EventID]}),
    ]);
    // inline: a confirmation shows the failure itself, so it gets the text instead of a toast.
    const run = (action: () => Promise<void>, done: string, fallback: string, inline = false) => async () => {
        if (preview && !simulation.active) { toast(t("participation.preview.noChanges")); return; }
        try {
            await action();
            if (!simulation.active) await refresh();
            toast.success(done);
        } catch (error) {
            if (inline) throw new Error(errorText(error, fallback), {cause: error});
            const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
            if (!(done === t("participation.team.renamed") && (code === ApiErrorCode.TeamNameInvalid || code === ApiErrorCode.TeamExists || code === ApiErrorCode.NameInvalidCharacters))) toastFailure(error, errorText(error, fallback));
            throw error;
        }
    };
    // Leaving and, for the captain, disbanding stand beside the team's name.
    const ownActions = !!own && (captain ? disband && !formed : leave);
    const leaveLabel = t(captain ? "participation.team.disband" : formed ? "participation.team.leaveEvent" : "participation.team.leave");
    const leaveTeam = captain
        ? () => setConfirm({title: t("participation.team.disbandTitle"), text: t("participation.team.disbandText"), action: t("participation.team.disbandAction"), busy: t("common.busy.disbanding"), danger: true, run: run(() => simulation.active ? Promise.resolve(simulation.update({team: null})) : disbandEventTeam(event.EventID, team.ID), t("participation.team.disbanded"), t("participation.team.disbandFailed"), true)})
        : () => setConfirm({title: t(formed ? "participation.team.leaveEventTitle" : "participation.team.leaveTitle"), text: t(formed ? "participation.team.leaveEventText" : "participation.team.leaveText"), action: t(formed ? "participation.team.leaveEventAction" : "participation.team.leaveAction"), busy: t("common.busy.leaving"), danger: true, run: run(() => simulation.active ? Promise.resolve(simulation.update({team: null})) : leaveEventTeam(event.EventID), t("participation.team.left"), t("participation.team.leaveFailed"), true)});
    const memberActions = (member: TeamMember) => {
        if (member.Own || preview && !simulation.active || !captain || !manage || member.Pending || finished) return null;
        const name = member.DisplayName;
        return <>
            <IconAction label={t("participation.team.makeCaptainFor", {name})} icon={<Crown size={18} aria-hidden="true" />} onClick={() => setConfirm({title: t("participation.team.transferTitle"), text: t("participation.team.transferText", {name}), action: t("participation.team.transferAction"), busy: t("common.busy.transferring"), run: run(() => simulation.active ? Promise.resolve(simulation.update({team: {...team, Role: 1, CaptainID: member.UserID}})) : transferEventTeamCaptain(event.EventID, team.ID, member.UserID), t("participation.team.transferred"), t("participation.team.transferFailed"), true)})} />
            {remove && <IconAction danger label={t("participation.team.kickFor", {name})} icon={<Trash2 size={18} aria-hidden="true" />} onClick={() => setConfirm({title: t("participation.team.kickTitle"), text: t("participation.team.kickText", {name}), action: t("participation.team.kickAction"), busy: t("common.busy.excluding"), danger: true, run: run(() => simulation.active ? Promise.resolve(simulation.update({team: {...team, MemberCount: Math.max(1, team.MemberCount - 1)}})) : kickEventTeamMember(event.EventID, team.ID, member.UserID), t("participation.team.kicked"), t("participation.team.kickFailed"), true)})} />}
        </>;
    };
    // The invitation is the captain's, while people may still join.
    const inviting = (!preview || simulation.active) && captain && rosterOpen && !formed && !finished;
    const validity = joinLinkValidity(team.JoinCodeExpiresAt, now);
    const link = team.JoinCode ? joinLink(globalThis.location?.origin ?? "", team.JoinCode) : "";
    const copyInvite = async () => {
        try {
            await navigator.clipboard.writeText(link);
            toast.success(t("participation.team.link.copied"));
        } catch (failure) { toastFailure(failure, t("participation.team.link.copyFailed")); }
    };
    // The organisers' team has no size of its own: only how many are in it is said.
    const max = organisers ? undefined : team.MaxTeamSize ?? info?.MaxTeamSize;
    const data = stats.stats;
    const solves = data ? withDone(data.Team.Solves, progress?.done ?? []) : [];
    const teamState: BlockState = !data ? (stats.state as BlockState) : solves.length === 0 ? "empty" : "ready";
    // How far the team got: its place stands in the rating only.
    const facts: Fact[] = data && started ? [
        ...(progress?.points !== false ? [["points", formatNumber(data.Points), tPlural("participation.my.points", data.Points)] as Fact] : []),
        ...(!(preview && !simulation.active) && progress && progress.total > 0 ? [["solved", t("participation.stats.outOf", {solved: progress.solved, total: progress.total}), t("participation.my.solved")] as Fact] : []),
        ...(data.Team.FirstBloods > 0 ? [["first", formatNumber(data.Team.FirstBloods), tPlural("participation.my.firstBloods", data.Team.FirstBloods)] as Fact] : []),
    ] : [];
    const mayManage = !(preview && !simulation.active) && !finished;
    // Nothing stands by the name at rest: the pencil shows on the card under a pointer or focus, what ends the
    // membership waits in the menu.
    const headActions = mayManage && !organisers && captain && manage && <IconAction label={t("participation.my.renameTeam")} icon={<Pencil size={18} aria-hidden="true" />} placement="right" onClick={() => setRenaming(true)} />;
    const headMenu = mayManage && !organisers && ownActions && <TeamMenu label={leaveLabel} disbands={captain} onSelect={leaveTeam} />;
    const free = max ? max - team.MemberCount : null;
    const min = team.MinTeamSize ?? info?.MinTeamSize;
    const missingLabels = (teamFieldForm?.Document.blocks ?? []).flatMap(block => "key" in block && (team.MissingFields ?? []).includes(block.key) && "label" in block ? [block.label] : []);
    // Optional questions never count as missing: an untouched questionnaire is still not filled in.
    const answered = Object.values(team.ExtraFields ?? {}).some(value => value !== "" && value !== null);
    const filled = answered && !team.MissingFields?.length;
    // A question nobody may change any more is nothing left to do.
    const fillable = !!teamFieldForm && captain && (participation?.EditAnswers?.Allowed ?? !finished) && hasChangeable(teamFieldForm, team.MissingFields ?? []);
    const todos: Todo[] = [
        ...(organisers ? [] : [{key: "gather", title: t("participation.my.gather"), done: !missingMembers(team.MemberCount, min) && !exceededMaximum(team.MemberCount, max),
            note: [tPlural("participation.my.people", team.MemberCount), min && max ? t("participation.my.needed", {min, max}) : ""].filter(Boolean).join(", ")}]),
        ...(teamFieldForm?.Enabled && (filled || fillable || team.MissingFields?.length) ? [{key: "data", title: t("participation.team.fieldsTitle"), done: filled,
            note: team.MissingFields?.length ? t("participation.my.notFilled", {fields: missingLabels.join(", ")}) : t(filled ? "participation.my.filled" : "participation.my.empty"),
            action: fillable ? t("participation.my.fill") : undefined,
            run: () => {if (answered || asked) openData(); else setAsked(true);}}] : []),
    ];
    const teamData = teamFieldForm?.Enabled && <div id="team-data"><AnswersCard scope="team" erased={team.ErasedFields} title={t("participation.team.fieldsTitle")} form={teamFieldForm} answers={team.ExtraFields as ParticipantAnswers}
        missing={team.MissingFields ?? []} canEdit={captain && (participation?.EditAnswers?.Allowed ?? !finished)} editLabel={t("participation.my.editTeamData")}
        onSave={async draft => {
            await run(() => simulation.active ? Promise.resolve(simulation.update({team: {...team, ExtraFields: draft}})) : updateOwnTeamFields(event.EventID, team.ID, changedEditableAnswers(teamFieldForm, team.ExtraFields as ParticipantAnswers, draft, team.MissingFields ?? [])).then(() => undefined), t("participation.team.fieldsSaved"), t("participation.team.fieldsSaveFailed"), true)();
        }} /></div>;
    return <div className="event-pp is-board">
        <TeamHeader info={info} team={team} facts={facts} startsAt={started ? undefined : event.StartTime} now={now} finished={finished} actions={(headActions || headMenu) && <span className="event-pp-reveal">{headActions}{headMenu}</span>} renaming={renaming && captain && manage} setRenaming={setRenaming}
            onRename={name => run(() => simulation.active ? Promise.resolve(simulation.update({team: {...team, Name: name}})) : renameEventTeam(event.EventID, team.ID, name), t("participation.team.renamed"), t("participation.team.renameFailed"))()} />
        {(!preview || simulation.active) && <FormationCard team={team} captain={captain} formed={formed} needsConfirmation={simulation.active ? simulatedNeedsConfirmation(formed, lifecycle.data?.JoinPolicy) : !!participation?.TeamNeedsConfirmation} form={formCap}
            onForm={() => setConfirm({title: t("participation.team.formTitle"), text: t("participation.team.formText"), action: t("participation.team.formAction"), busy: t("common.busy.approving"), run: run(() => simulation.active ? Promise.resolve(simulation.update({team: {...team, Formed: true, FormedAt: new Date().toISOString()}})) : formEventTeam(event.EventID), t("participation.team.formed"), t("participation.team.formFailed"), true)})} />}
        {/* The columns come whole: filled one by one, they moved each other. */}
        {started && teamState === "loading" || !preview && !simulation.active && members.isLoading ? <EventLoading event={event} page label={t("participation.loading")} /> : <div className="event-pp-cols">
            <div className="event-pp-column">
                {!started && <BeforeStart todos={todos} blocking={progress?.blocking} />}
                {!started && (answered || asked) && teamData}
                {/* Nothing solved yet: no empty table. */}
                {started && teamState !== "empty" && <SolvesTable event={event} state={teamState} solves={solves} now={now} showSolver error={stats.error} onRetry={stats.retry} title={t("participation.my.whoSolved")} />}
                {organisers && started && teamState === "empty" && <p className="event-mark">{t("participation.my.noSolves")}</p>}
            </div>
            <div className="event-pp-column is-side">
                <MembersCard event={event} roster={roster} error={members.error} onRetry={() => void members.refetch()} stats={data?.Team.Members ?? []} actions={memberActions} roleLabels={roleLabels}
                    count={team.MemberCount} max={max} byPoints={progress?.points !== false} shared={started}>
                    {inviting && (free === null || free > 0) && <div className="event-pp-invite">
                        <strong>{free === null ? t("participation.my.inviteTitle") : tPlural("participation.my.inviteMore", free)}</strong>
                        <div className="event-pp-invite__row">
                            <input className="ib-input ib-input--mono" readOnly aria-label={t("participation.team.link.label")} value={validity.expired ? "" : link} onFocus={focus => focus.target.select()} />
                            <IconAction label={t("participation.team.link.copy")} icon={<Copy size={18} aria-hidden="true" />} disabled={!link || validity.expired} onClick={() => void copyInvite()} />
                            {manage && <IconAction label={t("participation.my.reissue")} icon={<RefreshCw size={18} aria-hidden="true" />} onClick={() => setRegenerating(true)} />}
                        </div>
                        <p className="event-pp-invite__meta">{[team.JoinCodeExpiresAt && validity.text, participation?.RegistrationClosesAt && rosterStatusLine(participation, true)].filter(Boolean).join(" · ")}</p>
                    </div>}
                </MembersCard>
                {started && teamData}
            </div>
        </div>}
        <RegenerateLinkDialog open={regenerating} onClose={() => setRegenerating(false)} onRegenerate={async (expiry: JoinLinkExpiry) => { await run(() => simulation.active ? Promise.resolve(simulation.update({team: {...team, JoinCode: `preview-${crypto.randomUUID()}`}})) : regenerateEventTeamCode(event.EventID, team.ID, expiry), t("participation.team.link.updated"), t("participation.team.link.updateFailed"), true)(); }} />
        <TeamConfirm confirm={confirm} onClose={() => setConfirm(null)} />
    </div>;
}

// Team formation: only where the team waits for its captain (late join) does the captain get the confirm action
// here; the start forms every other team, and nothing about formation is shown.
export function FormationCard({captain, formed, needsConfirmation, form, onForm}: {team: OwnTeam; captain: boolean; formed: boolean; needsConfirmation: boolean; form: Participation["FormTeam"] | undefined; onForm: () => void}) {
    const t = useT()
    if (formed || !captain || !needsConfirmation) return null;
    const reason = form && !form.Allowed ? reasonText(form.Reason) : "";
    return <section className="event-pp-formation" aria-label={t("participation.team.formTitle")}>
        <p>{reason || t("participation.team.notFormed")}
            {!reason && <EventTooltip content={t("participation.team.formNote")}>{tooltipID => <button type="button" className="event-cmodal__help" aria-label={t("participation.team.notFormedMore")} aria-describedby={tooltipID}>?</button>}</EventTooltip>}</p>
        {form?.Allowed && <button type="button" className="ib-btn ib-btn--primary" onClick={onForm}>{t("participation.team.form")}</button>}
    </section>;
}

// The “Team” tab of “My participation”: the roster, the team's results and, for the captain, the join link and the roster management.
export function TeamTab() {
    const t = useT()
    const access = useParticipantContext();
    const guest = useGuestEvent();
    const staff = useStaffAccess(guest?.EventID);
    const linkCode = useLinkCode();
    const event = access?.event ?? guest;
    const simulation = useParticipantPreview(event?.EventID);
    const registration = useParticipation(event?.EventID, !!event && !simulation.active);
    const now = useNow();
    const previewing = !access && staff.staff;
    const previewStats = useParticipationStats(event?.EventID, {preview: previewing, enabled: previewing});
    if (!event) return <EventLoading page label={t("participation.loading")} />;
    if (simulation.active) {
        const team = simulation.state!.team;
        const allowed = {Allowed: true, Reason: ""};
        const roster = {Allowed: !team?.Formed, Reason: team?.Formed ? "team_formed" : ""};
        const simulatedParticipation = {RosterOpen: !team?.Formed, TeamFormed: !!team?.Formed, ManageTeam: roster, LeaveTeam: allowed, DisbandTeam: roster, RemoveMember: roster, EditAnswers: allowed, FormTeam: {Allowed: !team?.Formed && team?.Admitted !== false, Reason: team?.Admitted === false ? "below_minimum" : ""}} as Participation;
        return team ? <TeamSection event={event} info={null} team={team} participation={simulatedParticipation} rosterOpen={!team.Formed} finished={false} preview now={now} />
            : <div className="event-pp is-board"><NoTeam event={event} rosterOpen closedReason="" linkCode={linkCode} preview /></div>;
    }
    if (registration.isPending) return <EventLoading event={event} page label={t("participation.loading")} />;
    if (registration.isError) return <EventLoadError message={t("participation.team.loadFailed")} error={registration.error} onRetry={() => void registration.refetch()} />;
    const participation = registration.data ?? null;
    const rosterOpen = participation?.RosterOpen ?? false;
    // Whoever has no team after the start is told who can put them in one, not only that the rosters are closed.
    const closedReason = participation?.RosterReason === "roster_frozen_at_start" && !access?.ownTeam ? t("participation.noTeam.frozenAtStart") : reasonText(participation?.RosterReason ?? "");
    const finished = !!event.FinishTime && Date.parse(event.FinishTime) <= now;
    if (previewing) {
        if (previewStats.unavailable) return <EmptyState picture="list" message={t("participation.preview.noModerators")} />;
        if (previewStats.notMember) return <EmptyState picture="list" message={t("participation.preview.notMember")} />;
        if (previewStats.state === "loading") return <EventLoading event={event} page label={t("participation.loading")} />;
        if (!previewStats.stats) return <EventLoadError message={t("participation.team.loadFailed")} error={previewStats.error} onRetry={previewStats.retry} />;
    }
    const info = access?.participantInfo ?? null;
    const team = previewing ? (previewStats.stats ? moderatorsTeam(previewStats.stats) : null) : access?.ownTeam ?? null;
    return <>
        {team
            ? <TeamSection event={event} info={info} team={team} participation={participation} rosterOpen={rosterOpen} finished={finished} preview={previewing} now={now} />
            : <div className="event-pp is-board"><NoTeam event={event} rosterOpen={rosterOpen} closedReason={closedReason} createReason={participation && participation.CreateTeam && !participation.CreateTeam.Allowed ? reasonText(participation.CreateTeam.Reason) : ""} joinReason={participation && participation.JoinTeam && !participation.JoinTeam.Allowed ? reasonText(participation.JoinTeam.Reason) : ""} linkCode={linkCode} preview={previewing} min={info?.MinTeamSize} max={info?.MaxTeamSize} until={participation?.RegistrationClosesAt} /></div>}
    </>;
}
