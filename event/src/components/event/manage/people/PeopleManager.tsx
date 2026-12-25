"use client";

import { useT } from "@/i18n/useT"
import {useMemo, useRef, useState} from "react";
import Link from "next/link";
import {usePathname, useRouter, useSearchParams} from "next/navigation";
import {keepPreviousData, useQuery, useQueryClient} from "@tanstack/react-query";
import {AlertCircle, Check, Clock, Lock, Plus, Search, X} from "lucide-react";
import {toast} from "react-hot-toast";
import {apiErrorText} from "@/api/apiErrors";
import {acceptInvitationFor, loadPeople, moveParticipantToTeam, type PeopleData} from "@/api/managePeople";
import {decideManageParticipant, resendManageInvitation, revokeManageInvitation} from "@/api/manageParticipants";
import {changeManageTeamMember, deleteManageTeam, formManageTeam, setManageTeamHidden, setManageTeamAdmission, transferManageTeamCaptain, formAllManageTeams} from "@/api/manageTeams";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventSelect} from "@/components/ui/EventSelect";
import {toastApiError} from "@/components/ui/toastApiError";
import { tPlural } from "@/i18n/t";
import {CreateTeamDialog} from "../CreateTeamDialog";
import {InviteParticipantsDialog} from "../InviteParticipantsDialog";
import {formatDateTime} from "@/utils/dateTime";
import {useManager} from "../ManagerShell";
import {useHasKey} from "../managerContext";
import {ChangeEmailDialog, ReplaceMemberDialog} from "./PeopleDialogs";
import {SignInCodeDialog} from "./SignInCodeDialog";
import {signInCodeStatus} from "@/components/event/signin/useCodeSignIn";
import {getCurrentUser} from "@/api/clientAuth";
import {PersonAnswers, PersonStaffFields, TeamEditor, TeamResultsLine, TeamStaffFields} from "./PeopleExtras";
import {
    admissionReasons, attention, buildPeople, buildTeams, matchPerson, matchTeam, missingPeople, sortAndFilter, teamAdmission,
    type AdmissionReason, type Attention, type PeopleFilter, type Person, type Team,
} from "./peopleModel";
import "./people.css";

type View = "people" | "teams";
const views: View[] = ["people", "teams"];
const filters: PeopleFilter[] = ["all", "attention", "noTeam", "notAdmitted"];

type Dialog = {kind: "code"; person: Person} | {kind: "createTeams"} | {kind: "add"; team: Team | null} | {kind: "email"; person: Person} | {kind: "replace"; team: Team; person: Person} | null;
type Confirm = {kind: "accept" | "revoke" | "remove" | "reject"; person: Person; team?: Team} | {kind: "form" | "deleteTeam"; team: Team; person?: undefined} | {kind: "formAll"; team?: undefined; person?: undefined} | null;

function Status({tone, icon, children}: {tone: "ok" | "warn" | "bad" | "dim"; icon?: "check" | "clock" | "alert" | "lock"; children: string}) {
    const Icon = icon === "check" ? Check : icon === "clock" ? Clock : icon === "alert" ? AlertCircle : icon === "lock" ? Lock : null;
    return <span className={`people-st people-st--${tone}`}>{Icon && <Icon size={14} aria-hidden="true" />}{children}</span>;
}

const label = (person: Person) => person.name || person.email;

// Only what is not normal is said: a letter that failed, one still in the queue, an invitation without a letter. A letter the
// mail server took says nothing (and nothing says it was read).
function MailStatus({person}: {person: Person}) {
    const t = useT()
    if (person.state !== "invited") return null;
    if (person.mail === "failed") return <Status tone="bad" icon="alert">{t("manage.people.mail.failed")}</Status>;
    if (person.mail === "waiting" || person.mail === "deferred") return <Status tone="dim" icon="clock">{t("manage.people.mail.waiting")}</Status>;
    if (person.mail === "none") return <Status tone="warn" icon="alert">{t("manage.people.mail.none")}</Status>;
    return null;
}

// Only the departure from normal is said: a member says nothing.
function StateStatus({person}: {person: Person}) {
    const t = useT()
    if (person.state === "member") return null;
    if (person.state === "invited") return <Status tone="warn" icon="clock">{t("manage.people.state.invited")}</Status>;
    return <Status tone="dim" icon="clock">{t("manage.people.state.application")}</Status>;
}

const reasonText = (reason: AdmissionReason) => tPlural("manage.people.admission.needMore", reason.count);

// An admitted team says nothing; one that is not says why, in one line, from what the server returned.
function AdmissionStatus({team}: {team: Team}) {
    const t = useT()
    const admission = teamAdmission(team);
    // The jury's decision about the team stands beside its admission.
    const standing = team.standing ? <Status tone="warn" icon="lock">{t(`manage.people.standing.${team.standing}`)}</Status> : null;
    if (admission === "admitted") return standing;
    if (admission === "manual") return <>{standing}<Status tone="dim">{t("manage.people.admission.manual")}</Status></>;
    const reasons = admissionReasons(team);
    return <>{standing}<Status tone="warn" icon="lock">{t("manage.people.admission.not")}</Status>{reasons.length > 0 && <small>{reasonText(reasons[0])}{reasons.length > 1 ? ` +${reasons.length - 1}` : ""}</small>}</>;
}

export function PeopleManager() {
    const t = useT()
    const {event} = useManager();
    const has = useHasKey();
    // What a person may do is what the keys of the routes behind the buttons say; without a key the button is not there.
    const may = {
        person: has("event.participants.update"), revoke: has("event.participants.delete"),
        team: has("event.teams.update"), teamRemove: has("event.teams.delete"), journal: has("event.journal.read"), attempts: has("event.attempts.read"),
    };
    const eventID = event.EventID;
    const teamMode = event.Participation === 1;
    const queryClient = useQueryClient();
    const key = useMemo(() => ["event-people", eventID], [eventID]);
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const viewParam = searchParams?.get("view");
    const view: View = views.includes(viewParam as View) && (teamMode || viewParam !== "teams") ? viewParam as View : "people";
    const openedPerson = searchParams?.get("person") || null;
    const openedTeam = searchParams?.get("team") || null;
    const [text, setText] = useState("");
    const [filter, setFilter] = useState<PeopleFilter>(() => filters.find(name => name === searchParams?.get("filter")) ?? "all");
    const [showAllAttention, setShowAllAttention] = useState(false);
    const [dialog, setDialog] = useState<Dialog>(null);
    // «Код для входу»: the switch is on, the event is not over, and the person takes part (never oneself).
    const codes = useQuery(signInCodeStatus);
    const myID = useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, enabled: false}).data?.ID;
    const [openedAt] = useState(() => Date.now());
    const codesOpen = may.person && codes.data === true && !(event.FinishTime && Date.parse(event.FinishTime) < openedAt);
    const mayGetCode = (p: Person) => codesOpen && (p.state === "member" || p.state === "invited") && p.id !== myID;
    const [confirm, setConfirm] = useState<Confirm>(null);
    const [confirmBusy, setConfirmBusy] = useState(false);
    const [confirmError, setConfirmError] = useState("");
    const [busy, setBusy] = useState<string[]>([]);
    const queued = useRef(0);
    const chain = useRef<Promise<void>>(Promise.resolve());

    const query = useQuery({queryKey: key, queryFn: () => loadPeople(eventID, teamMode), refetchOnWindowFocus: false, placeholderData: keepPreviousData});
    const people = useMemo(() => buildPeople(query.data?.participants ?? [], query.data?.teams ?? []), [query.data]);
    const teams = useMemo(() => buildTeams(query.data?.teams ?? [], people), [query.data, people]);
    const issues = useMemo(() => attention(people, teams), [people, teams]);
    const personByID = useMemo(() => new Map(people.map(person => [person.id, person])), [people]);
    const teamByID = useMemo(() => new Map(teams.map(team => [team.id, team])), [teams]);
    const query_ = text.trim();

    function go(patch: Record<string, string | null>) {
        const params = new URLSearchParams(window.location.search);
        for (const [name, value] of Object.entries(patch)) {if (value) params.set(name, value); else params.delete(name);}
        const qs = params.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname, {scroll: false});
    }
    const refresh = () => queryClient.invalidateQueries({queryKey: key});

    // An instant action: the list changes before the server answers, the calls go one after another, and only when the last
    // one is done is the list read again (so a quick second click is never overwritten by the answer to the first).
    function act(ids: string[], change: ((data: PeopleData) => PeopleData) | null, call: () => Promise<unknown>, done?: string) {
        setBusy(list => [...list, ...ids]);
        if (change) queryClient.setQueryData<PeopleData>(key, data => data ? change(data) : data);
        queued.current++;
        chain.current = chain.current.then(async () => {
            try {
                await call();
                if (done) toast.success(done);
            } catch (failure) {
                toastApiError(failure, t("manage.people.failed"));
            } finally {
                queued.current--;
                setBusy(list => {const rest = [...list]; for (const id of ids) {const at = rest.indexOf(id); if (at >= 0) rest.splice(at, 1);} return rest;});
                if (queued.current === 0) await refresh();
            }
        });
    }
    const patchPerson = (id: string, patch: Partial<PeopleData["participants"][number]>) => (data: PeopleData): PeopleData =>
        ({...data, participants: data.participants.map(p => p.UserID === id ? {...p, ...patch} : p)});

    function resend(person: Person) {
        act([person.id], patchPerson(person.id, {InvitationSentAt: new Date().toISOString(), InvitationMail: "waiting"}), () => resendManageInvitation(eventID, person.id), t("manage.people.done.resent", {email: person.email}));
    }
    function move(person: Person, teamID: string) {
        const target = teamByID.get(teamID);
        if (!target) return;
        const sizes = (data: PeopleData): PeopleData => ({...data, teams: data.teams.map(team => team.ID === teamID ? {...team, MemberCount: team.MemberCount + 1} : team.ID === person.teamID ? {...team, MemberCount: Math.max(0, team.MemberCount - 1)} : team)});
        act([person.id], data => sizes(patchPerson(person.id, {TeamID: teamID, TeamName: target.name})(data)), () => moveParticipantToTeam(eventID, person.id, teamID), t("manage.people.done.moved", {name: label(person), team: target.name}));
    }
    function setHidden(team: Team, hidden: boolean) {
        act([team.id], data => ({...data, teams: data.teams.map(item => item.ID === team.id ? {...item, Hidden: hidden} : item)}), () => setManageTeamHidden(eventID, team.id, hidden), t(hidden ? "manage.people.done.hidden" : "manage.people.done.shown", {team: team.name}));
    }
    function approve(person: Person) {
        act([person.id], patchPerson(person.id, {Status: 2, Invited: false}), () => decideManageParticipant(eventID, person.id, "approve"), t("manage.people.done.approve", {name: label(person)}));
    }
    function makeCaptain(person: Person, team: Team) {
        act([person.id, team.id], data => ({...data, teams: data.teams.map(item => item.ID === team.id ? {...item, CaptainID: person.id} : item)}), () => transferManageTeamCaptain(eventID, team.id, person.id), t("manage.people.done.captain", {name: label(person)}));
    }
    function admit(team: Team, manually: boolean) {
        act([team.id], data => ({...data, teams: data.teams.map(item => item.ID === team.id ? {...item, AdmittedManually: manually, Admitted: manually || item.Admitted} : item)}), () => setManageTeamAdmission(eventID, team.id, manually), t(manually ? "manage.people.done.admitted" : "manage.people.done.admissionRemoved", {team: team.name}));
    }

    async function confirmed() {
        if (!confirm) return;
        setConfirmBusy(true); setConfirmError("");
        let formedCount = 0;
        try {
            if (confirm.kind === "accept") await acceptInvitationFor(eventID, confirm.person.id);
            else if (confirm.kind === "revoke") await revokeManageInvitation(eventID, confirm.person.id);
            else if (confirm.kind === "reject") await decideManageParticipant(eventID, confirm.person.id, "reject");
            else if (confirm.kind === "form") await formManageTeam(eventID, confirm.team.id);
            else if (confirm.kind === "formAll") formedCount = await formAllManageTeams(eventID);
            else if (confirm.kind === "deleteTeam") {await deleteManageTeam(eventID, confirm.team.id); go({team: null});}
            else if (confirm.team && confirm.person) await changeManageTeamMember(eventID, confirm.team.id, confirm.person.id, "remove");
            toast.success(confirm.kind === "formAll" ? t(formedCount > 0 ? "manage.people.done.formAll" : "manage.people.done.formAllNone", {count: formedCount})
                : t(`manage.people.done.${confirm.kind}`, {name: confirm.person ? label(confirm.person) : "", team: confirm.team?.name ?? ""}));
            setConfirm(null);
            await refresh();
        } catch (failure) {
            setConfirmError(apiErrorText(failure, t("manage.people.failed")));
        } finally {setConfirmBusy(false);}
    }

    const state = query.isPending ? "loading" : query.isError && !query.data ? "error" : "ready";
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the helpers inside read the language; t changes with it
    const listed = useMemo(() => sortAndFilter(people, teams, filter), [t, people, teams, filter]);
    const foundPeople = useMemo(() => people.filter(person => matchPerson(person, query_)), [people, query_]);
    const foundTeams = useMemo(() => teams.filter(team => matchTeam(team, query_)), [teams, query_]);
    const countAtt = (f: PeopleFilter) => sortAndFilter(people, teams, f).length;
    const admittedTeams = teams.filter(team => teamAdmission(team) !== "not").length;
    const person = openedPerson ? personByID.get(openedPerson) ?? null : null;
    const team = openedTeam ? teamByID.get(openedTeam) ?? null : null;
    const panelOpen = !!person || !!team;

    function quickAction(p: Person) {
        if (!may.person) return null;
        if (p.state === "invited" && p.mail === "failed") return <button className="ib-btn" type="button" onClick={() => setDialog({kind: "email", person: p})}>{t("manage.people.action.changeEmail")}</button>;
        if (p.state === "invited") return <button className="ib-btn" type="button" disabled={busy.includes(p.id)} onClick={() => resend(p)}>{t("manage.people.action.resend")}</button>;
        if (p.state === "application") return <button className="ib-btn" type="button" disabled={busy.includes(p.id)} onClick={() => approve(p)}>{t("manage.people.action.approve")}</button>;
        if (teamMode && p.state === "member" && !p.teamID) return <button className="ib-btn" type="button" onClick={() => go({person: p.id, team: null})}>{t("manage.people.action.toTeam")}</button>;
        return null;
    }

    // Nothing in the section at all, not a search or a filter that found nothing.
    const wholeEmpty = !text && filter === "all" ? "table" as const : undefined;
    const resetAction = wholeEmpty ? undefined : <button className="ib-btn ib-btn--sm" type="button" onClick={() => {setText(""); setFilter("all");}}>{t("common.resetFilters")}</button>;

    function peopleTable(list: Person[]) {
        const compact = panelOpen;
        if (list.length === 0) return <div className="people-box"><div className="people-fill"><EmptyState message={t("manage.people.empty.people")} picture={wholeEmpty ?? "search"} action={resetAction} /></div></div>;
        return <div className="people-box"><table className={`people-table${compact ? " is-compact" : ""}`}>
            <thead><tr>
                <th scope="col">{t("manage.people.col.person")}</th>
                {teamMode && <th scope="col">{t("manage.people.col.team")}</th>}
                <th scope="col">{t("manage.people.col.state")}</th>
                <th scope="col" className="people-end"><span className="ib-sr">{t("manage.people.col.action")}</span></th>
            </tr></thead>
            <tbody>{list.map(p => <tr key={p.id} className={p.id === openedPerson ? "is-selected" : ""} onClick={event => {if (!(event.target as HTMLElement).closest("button,a")) go({person: p.id, team: null});}}>
                <td><button className="people-name" type="button" data-overflow-tip={label(p)} onClick={() => go({person: p.id, team: null})}>{label(p)}</button>{p.name && <small data-overflow-tip={p.email}>{p.email}</small>}</td>
                {teamMode && <td>{p.teamName ? <>{p.teamName}{p.captain && <span className="ib-tag ib-tag--sm ib-tag--role">{t("manage.people.captain")}</span>}</> : <Status tone="dim">{t("manage.people.noTeam")}</Status>}</td>}
                <td><StateStatus person={p} /><MailStatus person={p} /></td>
                <td className="people-end">{quickAction(p)}</td>
            </tr>)}</tbody>
        </table></div>;
    }

    function teamsTable(list: Team[]) {
        if (list.length === 0) return <div className="people-box"><div className="people-fill"><EmptyState message={t("manage.people.empty.teams")} picture={wholeEmpty ?? "search"} action={resetAction} /></div></div>;
        return <div className="people-box"><table className={`people-table${panelOpen ? " is-compact" : ""}`}>
            <thead><tr>
                <th scope="col">{t("manage.people.col.team")}</th>
                <th scope="col">{t("manage.people.col.members")}</th>
                <th scope="col">{t("manage.people.col.admission")}</th>
                <th scope="col" className="people-end"><span className="ib-sr">{t("manage.people.col.action")}</span></th>
            </tr></thead>
            <tbody>{list.map(item => <tr key={item.id} className={item.id === openedTeam ? "is-selected" : ""} onClick={event => {if (!(event.target as HTMLElement).closest("button,a")) go({team: item.id, person: null});}}>
                <td><button className="people-name" type="button" onClick={() => go({team: item.id, person: null})}>{item.name}</button><small>{tPlural("manage.people.seats", item.seats)}{item.min !== null ? ` · ${t("manage.people.min", {count: item.min})}` : ""}</small></td>
                <td>{item.members.length + item.pending.length === 0 ? <Status tone="dim">{t("manage.people.team.empty")}</Status> : [...item.members, ...item.pending].map(member => <div key={member.id} className="people-line">{label(member)}{member.state === "invited" && <Status tone={member.mail === "failed" ? "bad" : "warn"} icon={member.mail === "failed" ? "alert" : "clock"}>{t(member.mail === "failed" ? "manage.people.mail.failed" : "manage.people.state.invited")}</Status>}</div>)}</td>
                <td><AdmissionStatus team={item} /></td>
                <td className="people-end">{missingPeople(item) > 0 ? (may.person ? <button className="ib-btn" type="button" onClick={() => setDialog({kind: "add", team: item})}>{t("manage.people.action.addToTeam")}</button> : null) : teamAdmission(item) === "not" && may.team ? <button className="ib-btn" type="button" disabled={busy.includes(item.id)} onClick={() => admit(item, true)}>{t("manage.people.action.admit")}</button> : null}</td>
            </tr>)}</tbody>
        </table></div>;
    }

    function attentionRow(item: Attention) {
        const p = item.personID ? personByID.get(item.personID) : undefined;
        const tm = item.teamID ? teamByID.get(item.teamID) : undefined;
        if (p) {
            return <div className="people-att__row" key={item.key}>
                <div className="people-att__text"><b>{label(p)}</b>{p.name && <span>, {p.email}</span>}<small>{t(`manage.people.att.${item.kind}`)}{p.teamName ? ` · ${p.teamName}` : ""}</small></div>
                <div className="people-att__actions">
                    {may.person && <><button className="ib-btn" type="button" onClick={() => setDialog({kind: "email", person: p})}>{t("manage.people.action.changeEmail")}</button>
                    <button className="ib-btn" type="button" disabled={busy.includes(p.id)} onClick={() => resend(p)}>{t("manage.people.action.resend")}</button></>}
                </div>
            </div>;
        }
        if (tm) return <div className="people-att__row" key={item.key}>
            <div className="people-att__text"><b>{tm.name}</b><small>{t("manage.people.att.teamSmall", {have: tm.seats, min: tm.min ?? 0})}</small></div>
            <div className="people-att__actions">
                {may.person && <button className="ib-btn" type="button" onClick={() => setDialog({kind: "add", team: tm})}>{t("manage.people.action.addToTeam")}</button>}
                {may.team && <button className="ib-btn" type="button" disabled={busy.includes(tm.id)} onClick={() => admit(tm, true)}>{t("manage.people.action.admit")}</button>}
            </div>
        </div>;
        return null;
    }

    const shownAttention = showAllAttention ? issues : issues.slice(0, 4);
    const panel = !panelOpen ? null : <aside className="people-panel" aria-label={t("manage.people.panel")}>
        {person ? <PersonPanel onCode={mayGetCode(person) ? () => setDialog({kind: "code", person}) : undefined} eventID={eventID} onSaved={refresh} may={may} onApprove={() => approve(person)} onReject={() => {setConfirmError(""); setConfirm({kind: "reject", person});}} person={person} team={person.teamID ? teamByID.get(person.teamID) ?? null : null} teams={teams} busy={busy.includes(person.id)}
            onClose={() => go({person: null})} onResend={() => resend(person)} onEmail={() => setDialog({kind: "email", person})} onMove={teamID => move(person, teamID)}
            onAccept={() => {setConfirmError(""); setConfirm({kind: "accept", person});}} onRevoke={() => {setConfirmError(""); setConfirm({kind: "revoke", person});}}
            onCaptain={team => makeCaptain(person, team)} onRemove={team => {setConfirmError(""); setConfirm({kind: "remove", person, team});}}
            onReplace={team => setDialog({kind: "replace", team, person})} teamMode={teamMode} />
            : team ? <TeamPanel eventID={eventID} onHidden={hidden => setHidden(team, hidden)} onSaved={refresh} onDelete={() => {setConfirmError(""); setConfirm({kind: "deleteTeam", team});}} may={may} onForm={() => {setConfirmError(""); setConfirm({kind: "form", team});}} team={team} busy={busy} onClose={() => go({team: null})} onOpenPerson={id => go({person: id, team: null})} onAdd={() => setDialog({kind: "add", team})}
                onAdmit={manually => admit(team, manually)} onCaptain={member => makeCaptain(member, team)} onReplace={member => setDialog({kind: "replace", team, person: member})} /> : null}
    </aside>;

    const confirmTexts = confirm ? {
        title: t(`manage.people.confirm.${confirm.kind}.title`, {name: confirm.person ? label(confirm.person) : "", team: confirm.team?.name ?? ""}),
        description: t(`manage.people.confirm.${confirm.kind}.description`),
        confirmLabel: t(`manage.people.confirm.${confirm.kind}.confirm`), busyLabel: t(`manage.people.confirm.${confirm.kind}.busy`),
    } : null;

    return <div className="event-manage-settings people">
        <header className="event-manage-heading">
            <div>
                <h1>{t("manage.people.title")}</h1>
                {teamMode && <p>{t("manage.people.subtitleTeams", {admitted: admittedTeams, teams: teams.length})}</p>}
            </div>
            <div className="people-head-actions">
                {may.journal && <Link className="ib-btn" href="/manage/journal?objectType=participant">{t("manage.people.log.open")}</Link>}
                {teamMode && may.team && <button className="ib-btn" type="button" onClick={() => setDialog({kind: "createTeams"})}>{t("manage.people.createTeams")}</button>}
                {teamMode && may.team && teams.some(item => !item.formed) && <button className="ib-btn" type="button" onClick={() => {setConfirmError(""); setConfirm({kind: "formAll"});}}>{t("manage.people.formAll")}</button>}
                {may.person && <button className="ib-btn ib-btn--primary" type="button" onClick={() => setDialog({kind: "add", team: null})}><Plus size={16} aria-hidden="true" />{t("manage.people.add")}</button>}
            </div>
        </header>
        {state === "loading" ? <div className="people-box people-box--tall"><div className="people-fill"><EventLoading event={event} compact label={t("manage.people.loading")} /></div></div>
            : state === "error" ? <div className="people-box people-box--tall"><div className="people-fill"><EventLoadError message={t("manage.people.loadError")} onRetry={() => void query.refetch()} error={query.error} compact /></div></div>
                : <div className={`people-work${panel ? " has-panel" : ""}`}>
                    <div className="people-list">
                        {issues.length > 0 && <section className="people-att" aria-label={t("manage.people.att.title")}>
                            <div className="people-att__head"><span>{t("manage.people.att.title")}</span><span className="ib-counter ib-counter--quiet">{issues.length}</span>
                                {issues.length > 4 && <button className="ib-btn ib-btn--sm ib-btn--ghost" type="button" onClick={() => setShowAllAttention(value => !value)}>{t(showAllAttention ? "manage.people.att.less" : "manage.people.att.all")}</button>}</div>
                            {shownAttention.map(attentionRow)}
                        </section>}
                        <div className="people-tools">
                            <div className="ib-input-wrap ib-input-wrap--search people-search"><Search size={16} aria-hidden="true" />
                                <input className="ib-input" type="search" value={text} onChange={event => setText(event.target.value)} placeholder={t("manage.people.search.placeholder")} aria-label={t("manage.people.search.label")} autoComplete="off" /></div>
                            {!query_ && teamMode && <div className="ib-seg" role="group" aria-label={t("manage.people.view")}>
                                {(["people", "teams"] as const).map(name => <button key={name} type="button" aria-pressed={view === name} onClick={() => go({view: name === "people" ? null : name, person: null, team: null})}>{t(`manage.people.view.${name}`)}</button>)}
                            </div>}
                            {!query_ && view === "people" && <div className="ib-seg" role="group" aria-label={t("manage.people.filter")}>
                                {filters.filter(name => teamMode || name === "all" || name === "attention").map(name => <button key={name} type="button" aria-pressed={filter === name} onClick={() => setFilter(name)}>{t(`manage.people.filter.${name}`)}{name !== "all" && <> <span className="people-n">{countAtt(name)}</span></>}</button>)}
                            </div>}
                        </div>
                        {query_ ? <>
                            <h2 className="people-sub">{t("manage.people.found.people")} <span className="people-n">{foundPeople.length}</span></h2>{peopleTable(foundPeople)}
                            {teamMode && <><h2 className="people-sub">{t("manage.people.found.teams")} <span className="people-n">{foundTeams.length}</span></h2>{teamsTable(foundTeams)}</>}
                        </> : view === "teams" ? teamsTable(teams) : peopleTable(listed)}
                    </div>
                    {panel}
                </div>}
        {dialog?.kind === "createTeams" && <CreateTeamDialog eventID={eventID} open onOpenChange={open => {if (!open) setDialog(null);}} onCreated={async () => {await refresh();}} />}
        {dialog?.kind === "add" && <InviteParticipantsDialog eventID={eventID} open onOpenChange={open => {if (!open) setDialog(null);}} team={dialog.team ? {ID: dialog.team.id, Name: dialog.team.name} : null} onSent={async () => {await refresh();}} />}
        {dialog?.kind === "email" && <ChangeEmailDialog eventID={eventID} person={dialog.person} onClose={() => setDialog(null)} onDone={async () => {toast.success(t("manage.people.done.emailChanged")); await refresh();}} />}
        {dialog?.kind === "code" && <SignInCodeDialog event={event} userID={dialog.person.id} name={label(dialog.person)} onClose={() => setDialog(null)} />}
        {dialog?.kind === "replace" && <ReplaceMemberDialog eventID={eventID} team={dialog.team} person={dialog.person} onClose={() => setDialog(null)} onDone={async () => {toast.success(t("manage.people.done.replaced")); await refresh();}} />}
        <ConfirmDialog open={!!confirm} onCancel={() => setConfirm(null)} tone={confirm?.kind === "accept" || confirm?.kind === "form" || confirm?.kind === "formAll" ? "default" : "danger"} busy={confirmBusy} error={confirmError || undefined}
            title={confirmTexts?.title ?? ""} description={confirmTexts?.description} confirmLabel={confirmTexts?.confirmLabel ?? ""} busyLabel={confirmTexts?.busyLabel ?? ""} onConfirm={() => void confirmed()} />
    </div>;
}

type May = {person: boolean; revoke: boolean; team: boolean; teamRemove: boolean; journal: boolean; attempts: boolean};

function PersonPanel({onCode, eventID, onSaved, person, team, teams, busy, teamMode, may, onApprove, onReject, onClose, onResend, onEmail, onMove, onAccept, onRevoke, onCaptain, onRemove, onReplace}: {
    onCode?: () => void; eventID: string; onSaved: () => Promise<void>; person: Person; team: Team | null; teams: Team[]; busy: boolean; teamMode: boolean; may: May; onApprove: () => void; onReject: () => void; onClose: () => void; onResend: () => void; onEmail: () => void; onMove: (teamID: string) => void;
    onAccept: () => void; onRevoke: () => void; onCaptain: (team: Team) => void; onRemove: (team: Team) => void; onReplace: (team: Team) => void;
}) {
    const t = useT()
    const invited = person.state === "invited";
    const abnormalMail = invited && (person.mail === "failed" || person.mail === "waiting" || person.mail === "deferred" || person.mail === "none");
    const options = teams.filter(item => item.id !== person.teamID).map(item => ({value: item.id, label: item.name}));
    const mailLine = abnormalMail ? t(`manage.people.mailNote.${person.mail === "deferred" ? "waiting" : person.mail}`, {email: person.email})
        : person.invitedAt ? t("manage.people.mail.sentAt", {date: formatDateTime(person.invitedAt)}) : "";
    return <>
        <div className="people-panel__head"><div><h2>{label(person)}</h2>{person.name && <small>{person.email}</small>}</div>
            <button className="ib-icon-btn ib-icon-btn--sm" type="button" onClick={onClose} aria-label={t("common.close")}><X size={16} aria-hidden="true" /></button></div>
        {(person.state !== "member" || person.fieldsMissing > 0) && <div className="people-panel__block">
            {person.state !== "member" && <p><StateStatus person={person} /></p>}
            {person.fieldsMissing > 0 && <p><Status tone="warn" icon="alert">{tPlural("manage.people.panel.formMissing", person.fieldsMissing)}</Status></p>}
            {invited && may.person && <div className="people-acts"><button className="ib-btn" type="button" onClick={onAccept}>{t("manage.people.action.accept")}</button></div>}
            {person.state === "application" && <div className="people-acts">
                {may.person && <button className="ib-btn ib-btn--primary" type="button" disabled={busy} onClick={onApprove}>{t("manage.people.action.approve")}</button>}
                {may.revoke && <button className="ib-btn" type="button" onClick={onReject}>{t("manage.people.action.reject")}</button>}
            </div>}
        </div>}
        {invited && (mailLine || may.person || may.revoke) && <div className="people-panel__block"><h3>{t("manage.people.panel.mail")}</h3>
            {mailLine && <p className="people-note">{mailLine}</p>}
            <div className="people-acts">
                {may.person && <button className="ib-btn" type="button" onClick={onEmail}>{t("manage.people.action.changeEmail")}</button>}
                {may.person && <button className="ib-btn" type="button" disabled={busy} onClick={onResend}>{t("manage.people.action.resend")}</button>}
                {may.revoke && <button className="ib-btn" type="button" onClick={onRevoke}>{t("manage.people.action.revoke")}</button>}
            </div></div>}
        {onCode && <div className="people-panel__block"><div className="people-acts"><button className="ib-btn" type="button" onClick={onCode}>{t("manage.signInCode.action")}</button></div></div>}
        {teamMode && <div className="people-panel__block"><h3>{t("manage.people.col.team")}</h3>
            <p className="people-strong">{team ? team.name : t("manage.people.noTeam")}{person.captain && <span className="ib-tag ib-tag--sm ib-tag--role">{t("manage.people.captain")}</span>}</p>
            {may.person && <div className="ib-field"><label className="ib-field__label">{t(team ? "manage.people.moveTo" : "manage.people.addTo")}</label>
                <EventSelect ariaLabel={t(team ? "manage.people.moveTo" : "manage.people.addTo")} value="" options={options} placeholder={t("manage.people.chooseTeam")} disabled={busy || options.length === 0} onValueChange={value => value && onMove(value)} /></div>}
            {team && person.state === "member" && <div className="people-acts">
                {!person.captain && may.team && <button className="ib-btn" type="button" disabled={busy} onClick={() => onCaptain(team)}>{t("manage.people.action.makeCaptain")}</button>}
                {may.person && <button className="ib-btn" type="button" onClick={() => onReplace(team)}>{t("manage.people.action.replace")}</button>}
                {!person.captain && may.teamRemove && <button className="ib-btn" type="button" onClick={() => onRemove(team)}>{t("manage.people.action.removeFromTeam")}</button>}
            </div>}</div>}
        {person.state !== "invited" && <PersonAnswers eventID={eventID} person={person} />}
        {person.state !== "invited" && <PersonStaffFields eventID={eventID} person={person} canManage={may.person} onSaved={onSaved} />}
        {may.attempts && person.state === "member" && <div className="people-panel__block"><Link className="ib-btn" href={`/manage/submissions?tab=attempts&participantId=${encodeURIComponent(person.id)}`}>{t("manage.people.action.attempts")}</Link></div>}
    </>;
}

function TeamPanel({eventID, team, busy, may, onHidden, onSaved, onDelete, onForm, onClose, onOpenPerson, onAdd, onAdmit, onCaptain, onReplace}: {
    eventID: string; team: Team; busy: string[]; may: May; onHidden: (hidden: boolean) => void; onSaved: () => Promise<void>; onDelete: () => void; onForm: () => void; onClose: () => void; onOpenPerson: (id: string) => void; onAdd: () => void; onAdmit: (manually: boolean) => void; onCaptain: (person: Person) => void; onReplace: (person: Person) => void;
}) {
    const t = useT()
    const admission = teamAdmission(team);
    return <>
        <div className="people-panel__head"><div><h2>{team.name}</h2><small>{tPlural("manage.people.seats", team.seats)}{team.min !== null ? ` · ${t("manage.people.min", {count: team.min})}` : ""}</small></div>
            <button className="ib-icon-btn ib-icon-btn--sm" type="button" onClick={onClose} aria-label={t("common.close")}><X size={16} aria-hidden="true" /></button></div>
        <div className="people-panel__block">{(admission !== "admitted" || !!team.standing) && <p><AdmissionStatus team={team} /></p>}
            <div className="people-acts">
                {!team.formed && may.team && <button className="ib-btn" type="button" onClick={onForm}>{t("manage.people.action.form")}</button>}
                {admission === "not" && may.team && <button className="ib-btn" type="button" disabled={busy.includes(team.id)} onClick={() => onAdmit(true)}>{t("manage.people.action.admit")}</button>}
                {admission === "manual" && may.team && <button className="ib-btn" type="button" disabled={busy.includes(team.id)} onClick={() => onAdmit(false)}>{t("manage.people.action.unadmit")}</button>}
                {may.person && <button className="ib-btn" type="button" onClick={onAdd}>{t("manage.people.action.addToTeam")}</button>}
            </div></div>
        <div className="people-panel__block"><h3>{t("manage.people.col.members")}</h3>
            {team.members.length + team.pending.length === 0 && <p className="people-note">{t("manage.people.team.empty")}</p>}
            {[...team.members, ...team.pending].map(member => <div className="people-member" key={member.id}>
                <div><button className="people-name" type="button" onClick={() => onOpenPerson(member.id)}>{label(member)}</button>
                    <small>{member.id === team.captainID ? t("manage.people.captain") : member.state === "invited" ? t("manage.people.state.invited") : member.name ? member.email : ""}</small></div>
                {member.state === "member" && <div className="people-acts">
                    {member.id !== team.captainID && may.team && <button className="ib-btn ib-btn--sm" type="button" disabled={busy.includes(member.id)} onClick={() => onCaptain(member)}>{t("manage.people.action.makeCaptain")}</button>}
                    {may.person && <button className="ib-btn ib-btn--sm" type="button" onClick={() => onReplace(member)}>{t("manage.people.action.replace")}</button>}
                </div>}
            </div>)}</div>
        <TeamResultsLine eventID={eventID} team={team} />
        <TeamStaffFields eventID={eventID} team={team} canManage={may.team} onSaved={onSaved} />
        {may.team && <TeamEditor key={team.id} eventID={eventID} team={team} onHidden={onHidden} onSaved={onSaved} />}
        {may.teamRemove && <div className="people-panel__block"><div className="people-acts"><button className="ib-btn" type="button" onClick={onDelete}>{t("manage.people.action.deleteTeam")}</button></div></div>}
    </>;
}
