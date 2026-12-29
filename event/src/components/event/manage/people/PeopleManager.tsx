"use client";

import {HoverTooltip} from "@ui/controls/hover-tooltip";
import { useT } from "@/i18n/useT"
import {useCallback, useRef, useState} from "react";
import {usePathname, useRouter, useSearchParams} from "next/navigation";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {BookOpen, Check, UserRound, Users, X} from "lucide-react";
import {toast} from "react-hot-toast";
import {apiErrorText} from "@/api/apiErrors";
import {ManageApiError} from "@/api/manage";
import {loadTeams, moveParticipantToTeam} from "@/api/managePeople";
import {decideManageParticipant, getManageParticipant, resendManageInvitation, revokeManageInvitation, type ManageParticipant} from "@/api/manageParticipants";
import {getManageTeamProfile, type ManageTeam, type ManageTeamProfile, changeManageTeamMember, deleteManageTeam, setManageTeamHidden, setManageTeamAdmission, transferManageTeamCaptain} from "@/api/manageTeams";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {toastApiError} from "@/components/ui/toastApiError";
import { tPlural } from "@/i18n/t";
import type {FilterDef} from "@ui/table/filters";
import type {ColumnDef, ListQuery} from "@ui/table/useIndexList";
import {getManageConfig} from "@/api/manage";
import {PageName} from "@/components/event/manage/PageLine";
import {PeopleList, RowMenu, type ListHandle} from "./PeopleList";
import {captainName, unanswered, peopleAttention, peoplePage, personLabel as label, teamAttention, teamPage} from "./peoplePages";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventLoading} from "@/components/event/EventLoading";
import {AddPeopleDialog} from "../add/AddPeopleDialog";
import {FixRostersDialog} from "./FixRostersDialog";
import {NewTeamDialog} from "../add/NewTeamDialog";
import {Details} from "@ui/page/Details";
import {useManager} from "../ManagerShell";
import {useCanExport, useHasKey} from "../managerContext";
import {ChangeEmailDialog, ReplaceMemberDialog} from "./PeopleDialogs";
import {SignInCodeDialog} from "./SignInCodeDialog";
import {signInCodeStatus} from "@/components/event/signin/useCodeSignIn";
import {getCurrentUser} from "@/api/clientAuth";
import {PanelMark, PersonPanel, TeamPanel, PersonMenu, TeamMenu} from "./Panels";
import {AdmissionStatus, MailStatus, StateStatus, Status, admissionText} from "./statuses";
import {
    buildPeople, missingPeople, teamAdmission, teamFromView, type Person, type Team,
} from "./peopleModel";
import "./people.css";

type View = "people" | "teams";

type Dialog = {kind: "code"; person: Person} | {kind: "createTeams"} | {kind: "add"; team: Team | null} | {kind: "email"; person: Person} | {kind: "replace"; team: Team; person: Person} | {kind: "fix"; team?: Team} | null;
type Confirm = {kind: "revoke" | "remove" | "reject"; person: Person; team?: Team} | {kind: "deleteTeam"; team: Team; person?: undefined} | null;

// Teams and people are two pages of the menu; an individual event has only the people.
export function PeopleManager({view: page = "people"}: {view?: View}) {
    const t = useT()
    const {event} = useManager();
    const canExport = useCanExport();
    const has = useHasKey();
    // What a person may do is what the keys of the routes behind the buttons say; without a key the button is not there.
    const may = {
        person: has("event.participants.update"), revoke: has("event.participants.delete"),
        team: has("event.teams.update"), teamRemove: has("event.teams.delete"), journal: has("event.journal.read"), attempts: has("event.attempts.read"),
    };
    const eventID = event.EventID;
    const teamMode = event.Participation === 1;
    const queryClient = useQueryClient();
    const key = ["event-people", eventID];
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const problems = searchParams?.get("filter") === "attention";
    const openedPerson = searchParams?.get("person") || null;
    const openedTeam = searchParams?.get("team") || null;
    const view: View = !teamMode ? "people" : page;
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

    // The rows the list of teams shows now, for what depends on them: its column of states and «Сформувати всі».
    const [teamRows, setTeamRows] = useState<{rows: Team[]; total: number}>({rows: [], total: 0});
    const onTeamRows = useCallback((rows: Team[], total: number) => setTeamRows({rows, total}), []);
    const handleRef = useRef<ListHandle | null>(null);

    function go(patch: Record<string, string | null>) {
        const params = new URLSearchParams(window.location.search);
        for (const [name, value] of Object.entries(patch)) {if (value) params.set(name, value); else params.delete(name);}
        const qs = params.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname, {scroll: false});
    }
    const personKey = (id: string) => [...key, "person", id];
    const teamKey = (id: string) => ["event-management-team-profile", eventID, id];
    // Everything of the page is read anew: the list, the numbers and what the panel shows.
    async function refresh() {
        await Promise.all([queryClient.invalidateQueries({queryKey: key}), queryClient.invalidateQueries({queryKey: ["event-management-team-profile", eventID]})]);
    }

    // An instant action: the list changes before the server answers, the calls go one after another, and only when the last
    // one is done is the list read again (so a quick second click is never overwritten by the answer to the first).
    function act(ids: string[], change: () => void, call: () => Promise<unknown>, done?: string) {
        setBusy(list => [...list, ...ids]);
        change();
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
    // What is shown at once: the server's answer in the panel and the row of the list.
    function patchPerson(id: string, server: Partial<ManageParticipant>, row: Partial<Person>) {
        queryClient.setQueryData<ManageParticipant>(personKey(id), data => data ? {...data, ...server} : data);
        handleRef.current?.patch(id, row);
    }
    function patchTeam(id: string, server: Partial<ManageTeam>, row: Partial<Team>) {
        queryClient.setQueryData<ManageTeamProfile>(teamKey(id), data => data ? {...data, Team: {...data.Team, ...server}} : data);
        handleRef.current?.patch(id, row);
    }

    function resend(person: Person) {
        act([person.id], () => patchPerson(person.id, {InvitationSentAt: new Date().toISOString(), InvitationMail: "waiting"}, {invitedAt: new Date().toISOString(), mail: "waiting", stale: false}), async () => {
            const sent = await resendManageInvitation(eventID, person.id);
            if (sent.Skipped) toast(t("manage.people.done.resendSkipped", {email: person.email}));
            else toast.success(t("manage.people.done.resent", {email: person.email}));
        });
    }
    function move(person: Person, teamID: string) {
        const target = options.find(item => item.id === teamID);
        if (!target) return;
        act([person.id], () => patchPerson(person.id, {TeamID: teamID, TeamName: target.name}, {teamID, teamName: target.name}), () => person.teamID ? moveParticipantToTeam(eventID, person.id, teamID)
            // Moving is from a team to a team; a person without one is added to it.
            : changeManageTeamMember(eventID, teamID, person.id, "add"), t("manage.people.done.moved", {name: label(person), team: target.name}));
    }
    function setHidden(team: Team, hidden: boolean) {
        act([team.id], () => patchTeam(team.id, {Hidden: hidden}, {hidden}), () => setManageTeamHidden(eventID, team.id, hidden), t(hidden ? "manage.people.done.hidden" : "manage.people.done.shown", {team: team.name}));
    }
    function approve(person: Person) {
        act([person.id], () => patchPerson(person.id, {Status: 2, Invited: false}, {state: "member", mail: ""}), () => decideManageParticipant(eventID, person.id, "approve"), t("manage.people.done.approve", {name: label(person)}));
    }
    function makeCaptain(person: Person, team: Team) {
        act([person.id, team.id], () => patchTeam(team.id, {CaptainID: person.id}, {captainID: person.id}), () => transferManageTeamCaptain(eventID, team.id, person.id), t("manage.people.done.captain", {name: label(person)}));
    }
    function admit(team: Team, manually: boolean) {
        const admitted = manually || team.admitted;
        act([team.id], () => patchTeam(team.id, {AdmittedManually: manually, Admitted: admitted}, {admittedManually: manually, admitted}), () => setManageTeamAdmission(eventID, team.id, manually), t(manually ? "manage.people.done.admitted" : "manage.people.done.admissionRemoved", {team: team.name}));
    }

    async function confirmed() {
        if (!confirm) return;
        setConfirmBusy(true); setConfirmError("");
        try {
            if (confirm.kind === "revoke") await revokeManageInvitation(eventID, confirm.person.id);
            else if (confirm.kind === "reject") await decideManageParticipant(eventID, confirm.person.id, "reject");
            else if (confirm.kind === "deleteTeam") {await deleteManageTeam(eventID, confirm.team.id); go({team: null}); queryClient.removeQueries({queryKey: teamKey(confirm.team.id)});}
            else if (confirm.team && confirm.person) await changeManageTeamMember(eventID, confirm.team.id, confirm.person.id, "remove");
            toast.success(t(`manage.people.done.${confirm.kind}`, {name: confirm.person ? label(confirm.person) : "", team: confirm.team?.name ?? ""}));
            setConfirm(null);
            await refresh();
        } catch (failure) {
            setConfirmError(apiErrorText(failure, t("manage.people.failed")));
        } finally {setConfirmBusy(false);}
    }

    // The panel reads the one person or team it shows.
    const personQuery = useQuery({queryKey: personKey(openedPerson ?? ""), queryFn: () => getManageParticipant(eventID, openedPerson!), enabled: !!openedPerson, retry: false, refetchOnWindowFocus: false});
    const person = openedPerson && personQuery.data && personQuery.data.Status !== 3 ? buildPeople([personQuery.data], [])[0] : null;
    const teamID = openedTeam ?? person?.teamID ?? null;
    const teamQuery = useQuery({queryKey: teamKey(teamID ?? ""), queryFn: () => getManageTeamProfile(eventID, teamID!), enabled: teamMode && !!teamID, retry: false, refetchOnWindowFocus: false});
    const shownTeam = teamID && teamQuery.data?.Team?.ID === teamID ? teamFromView(teamQuery.data.Team) : null;
    // Who of the seated members has not answered yet: the card of a team does not say it.
    const waiting = useQuery({queryKey: [...key, "unanswered"], queryFn: () => unanswered(eventID), enabled: teamMode && !!openedTeam, retry: false, refetchOnWindowFocus: false}).data;
    const team = openedTeam && shownTeam ? {...shownTeam, members: shownTeam.members.map(member => waiting?.has(member.id) ? {...member, name: "", state: "invited" as const} : member)} : null;
    const options = useQuery({queryKey: [...key, "team-options"], queryFn: () => loadTeams(eventID), enabled: teamMode && (!!openedPerson || !!openedTeam), refetchOnWindowFocus: false}).data?.map(teamFromView) ?? [];
    // Something is asked for: the panel stands, with its loader or its error. What is gone closes it.
    const panelFailure = openedPerson ? personQuery.error : openedTeam ? teamQuery.error : null;
    const gone = panelFailure instanceof ManageApiError && panelFailure.status === 404;
    const panelOpen = !gone && (!!openedPerson || (!!openedTeam && teamMode));
    // The size a team may have, for «n з max» in the list.
    const config = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), enabled: teamMode && has("event.settings.read"), retry: false, refetchOnWindowFocus: false});
    const maxSize = config.data?.MaxTeamSize || null;

    const openPerson = (id: string) => go({person: id, team: null});
    const openTeam = (id: string) => go({team: id, person: null});
    const askConfirm = (next: Confirm) => {setConfirmError(""); setConfirm(next);};
    const peopleTrouble = useQuery({queryKey: [...key, "attention", "people"], queryFn: () => peopleAttention(eventID), enabled: view === "people", retry: false, refetchOnWindowFocus: false}).data;
    const teamTrouble = useQuery({queryKey: [...key, "attention", "teams"], queryFn: () => teamAttention(eventID), enabled: view === "teams", retry: false, refetchOnWindowFocus: false}).data;
    const problem = {on: problems, count: (view === "teams" ? teamTrouble : peopleTrouble?.count) ?? 0, set: (on: boolean) => go({filter: on ? "attention" : null})};

    // What is not the normal case of a person; an application is answered right here.
    function personNote(p: Person) {
        if (p.state === "member") return null;
        const mail = p.state === "invited" && ["failed", "skipped", "waiting", "deferred", "none"].includes(p.mail);
        return <div className="people-note-cell">
            <StateStatus person={p} />
            {mail && <MailStatus person={p} />}
            {p.state === "application" && may.person && <>
                <HoverTooltip text={t("manage.people.action.approve")}><button className="ib-icon-btn ib-icon-btn--sm" type="button" aria-label={t("manage.people.action.approve")} disabled={busy.includes(p.id)} onClick={() => approve(p)}><Check size={16} aria-hidden="true" /></button></HoverTooltip>
                <HoverTooltip text={t("manage.people.action.reject")}><button className="ib-icon-btn ib-icon-btn--sm ib-btn--danger-icon" type="button" aria-label={t("manage.people.action.reject")} disabled={busy.includes(p.id)} onClick={() => askConfirm({kind: "reject", person: p})}><X size={16} aria-hidden="true" /></button></HoverTooltip>
            </>}
        </div>;
    }
    const noteText = (p: Person) => p.state === "member" ? "" : p.state === "application" ? t("manage.people.state.application") : [t("manage.people.state.invited"), p.mail === "failed" ? t("manage.people.mail.failed") : ""].filter(Boolean).join(" · ");
    const sizeText = (item: Team) => maxSize ? `${item.seats} / ${maxSize}` : String(item.seats);

    const personColumns: ColumnDef<Person>[] = [
        {key: "who", label: t("manage.col.name"), sort: "who", width: 260, text: p => p.name, cell: p => <button className={`people-name${p.state === "invited" ? " people-none" : ""}`} type="button" aria-label={p.name || p.state === "invited" ? undefined : label(p)} onClick={() => openPerson(p.id)}>{p.name || (p.state === "invited" ? p.email : "—")}</button>},
        {key: "email", label: t("manage.col.email"), width: 260, text: (p: Person) => p.email, cell: (p: Person) => <span className="people-cut">{p.email}</span>},
        ...(teamMode ? [{key: "team", label: t("manage.people.col.team"), sort: "team", width: 260, beside: true, text: (p: Person) => p.teamName, cell: (p: Person) => p.teamName ? <span className="people-cut">{p.teamName}{p.captain && <span className="ib-tag ib-tag--sm ib-tag--role">{t("manage.people.captain")}</span>}</span> : <span className="people-none" aria-label={t("manage.people.noTeam")}>—</span>}] : []),
        ...((peopleTrouble?.counts?.Applications ?? 0) + (peopleTrouble?.counts?.Invitations ?? 0) > 0 ? [{key: "note", label: t("manage.people.col.state"), sort: "note", width: 380, text: noteText, cell: personNote}] : []),
    ];
    const teamColumns: ColumnDef<Team>[] = [
        {key: "team", label: t("manage.people.col.team"), sort: "team", width: 340, text: item => item.name, cell: item => <span className="people-cut"><button className="people-name" type="button" onClick={() => openTeam(item.id)}>{item.name}</button>{item.hidden && <span className="people-none"> · {t("manage.people.team.isHidden")}</span>}</span>},
        {key: "members", label: t("manage.people.col.members"), sort: "members", width: 160, beside: true, text: sizeText, cell: item => <span className={!item.admittedManually && (missingPeople(item) > 0 || (maxSize !== null && item.seats > maxSize)) ? "people-short" : undefined}>{sizeText(item)}</span>},
        {key: "captain", label: t("manage.people.col.captain"), sort: "captain", width: 260, text: captainName, cell: item => captainName(item) || <span className="people-none">—</span>},
        ...(teamRows.rows.some(item => item.standing || admissionText(item, maxSize, t)) ? [{key: "note", label: t("manage.people.col.state"), sort: "note", width: 380, text: (item: Team) => admissionText(item, maxSize, t), cell: (item: Team) => <AdmissionStatus team={item} max={maxSize} />}] : []),
    ];
    const choice = (key: string, name: string, options: [string, string][]): FilterDef => ({key, label: name, type: "choice", ops: ["in"], options: options.map(([value, text]) => ({value, label: text}))});
    const personDefs = [
        choice("state", t("manage.people.col.state"), [["member", t("manage.people.filter.member")], ["invited", t("manage.people.state.invited")], ["application", t("manage.people.state.application")]]),
        ...(teamMode ? [choice("team", t("manage.people.col.team"), [["in", t("manage.people.filter.inTeam")], ["none", t("manage.people.noTeam")]])] : []),
    ];
    const teamDefs = [choice("admission", t("manage.people.col.admission"), [["admitted", t("manage.people.filter.admitted")], ["manual", t("manage.people.admission.manual")], ["not", t("manage.people.admission.not")]])];

    const personMenu = (p: Person) => <RowMenu name={label(p)} items={[
        {label: t("manage.people.action.open"), onSelect: () => openPerson(p.id)},
        may.person && p.state === "invited" && {label: t("manage.people.action.changeEmail"), onSelect: () => setDialog({kind: "email", person: p})},
        may.person && p.state === "invited" && !busy.includes(p.id) && {label: t("manage.people.action.resend"), onSelect: () => resend(p)},
        may.team && teamMode && p.state === "member" && !p.teamID && {label: t("manage.people.action.toTeam"), onSelect: () => openPerson(p.id)},
        mayGetCode(p) && {label: t("manage.signInCode.action"), onSelect: () => setDialog({kind: "code", person: p})},
        may.revoke && p.state === "invited" && {label: t("manage.people.action.revoke"), onSelect: () => askConfirm({kind: "revoke", person: p})},
    ]} />;
    const teamMenu = (item: Team) => <RowMenu name={item.name} items={[
        {label: t("manage.people.action.open"), onSelect: () => openTeam(item.id)},
        may.person && {label: t("manage.people.action.addToTeam"), onSelect: () => setDialog({kind: "add", team: item})},
        may.team && teamAdmission(item) === "not" && !busy.includes(item.id) && {label: t("manage.people.action.admit"), onSelect: () => admit(item, true)},
        may.teamRemove && {label: t("manage.people.confirm.deleteTeam.confirm"), onSelect: () => askConfirm({kind: "deleteTeam", team: item})},
    ]} />;

    const menuItems = [
        ...(may.journal ? [{label: t("manage.people.log.open"), icon: BookOpen, href: "/manage/journal?objectType=participant"}] : []),
        ...(teamMode && may.team && (teamRows.total > teamRows.rows.length || teamRows.rows.some(item => !item.formed && !item.reopened)) ? [{label: t("manage.people.formAll"), icon: Users, onSelect: () => setDialog({kind: "fix"})}] : []),
    ];
    // The same way to add on both lists; a file is chosen inside the window.
    const add = [
        ...(may.person ? [{label: t("manage.people.addPeople"), icon: UserRound, onSelect: () => setDialog({kind: "add", team: null})}] : []),
        ...(teamMode && may.team ? [{label: t("manage.people.addTeam"), icon: Users, onSelect: () => setDialog({kind: "createTeams"})}] : []),
    ];

    const panelTitle = person ? label(person) : team ? team.name : t("manage.people.panel");
    const panelMeta = person ? (person.name ? person.email : undefined) : team ? `${maxSize ? t("manage.people.panel.sizeOf", {count: team.seats, max: maxSize}) : t("manage.people.panel.size", {count: team.seats})}${team.min !== null ? ` · ${t("manage.people.min", {count: team.min})}` : ""}` : undefined;
    const confirmRemove = (of: Person, from: Team) => {setConfirmError(""); setConfirm({kind: "remove", person: of, team: from});};
    const panelState = person ? (person.state !== "member" || person.fieldsMissing > 0) && <p className="people-state">{person.state !== "member" && <StateStatus person={person} />}<MailStatus person={person} />{person.fieldsMissing > 0 && <Status tone="warn" icon="alert">{tPlural("manage.people.panel.formMissing", person.fieldsMissing)}</Status>}</p>
        : team && (teamAdmission(team) !== "admitted" || !!team.standing) && <p className="people-state"><AdmissionStatus team={team} max={maxSize} /></p>;
    const panel = !panelOpen ? null : <Details key={openedPerson ?? openedTeam} title={panelTitle} meta={panelMeta} state={panelState || undefined}
        lead={person ? <PanelMark name={label(person)} /> : team ? <PanelMark /> : undefined} menu={person ? <PersonMenu onCode={mayGetCode(person) ? () => setDialog({kind: "code", person}) : undefined} onRevoke={may.revoke && person.state === "invited" ? () => {setConfirmError(""); setConfirm({kind: "revoke", person});} : undefined} />
            : team ? <TeamMenu team={team} may={may} busy={busy.includes(team.id)} onAdmit={manually => admit(team, manually)} onHidden={hidden => setHidden(team, hidden)} onDelete={() => {setConfirmError(""); setConfirm({kind: "deleteTeam", team});}} /> : undefined}
        onClose={() => go(openedPerson ? {person: null} : {team: null})}>
        {panelFailure ? <EventLoadError message={t("manage.people.loadError")} error={panelFailure} compact onRetry={() => void (openedPerson ? personQuery : teamQuery).refetch()} />
            : (!person && !team) || (teamMode && !!person?.teamID && teamQuery.isPending) ? <EventLoading event={event} />
            : person ? <PersonPanel eventID={eventID} onSaved={refresh} may={may} onApprove={() => approve(person)} onReject={() => {setConfirmError(""); setConfirm({kind: "reject", person});}} person={person} team={shownTeam} teams={options} busy={busy.includes(person.id)}
                onResend={() => resend(person)} onEmail={() => setDialog({kind: "email", person})} onMove={teamID => move(person, teamID)}
                onCaptain={team => makeCaptain(person, team)} onRemove={team => confirmRemove(person, team)}
                onReplace={team => setDialog({kind: "replace", team, person})} teamMode={teamMode} />
            : team ? <TeamPanel eventID={eventID} onSaved={refresh} may={may} onForm={() => setDialog({kind: "fix", team})} team={team} teams={options} busy={busy} onOpenPerson={id => go({person: id, team: null, view})} onAdd={() => setDialog({kind: "add", team})}
                onCaptain={member => makeCaptain(member, team)} onReplace={member => setDialog({kind: "replace", team, person: member})} onMove={(member, teamID) => move(member, teamID)} onRemove={member => confirmRemove(member, team)} /> : null}
    </Details>;

    const common = {scope: eventID, problem, handleRef, menuItems, canExport, add, details: panel, current: view === "teams" ? openedTeam : openedPerson};

    const confirmTexts = confirm ? {
        title: t(`manage.people.confirm.${confirm.kind}.title`),
        subject: [confirm.person ? label(confirm.person) : "", confirm.team?.name ?? ""].filter(Boolean).join(" · "),
        // Taking a member out of a formed team takes them out of the event, so the question says it.
        description: t(confirm.kind === "remove" && confirm.team?.formed && !confirm.team.reopened ? "manage.people.confirm.remove.formed" : `manage.people.confirm.${confirm.kind}.description`),
        confirmLabel: t(`manage.people.confirm.${confirm.kind}.confirm`), busyLabel: t(`manage.people.confirm.${confirm.kind}.busy`),
    } : null;

    return <div className="event-manage-settings people ib-index event-table-bleed">
        <PageName>{t(teamMode ? "manage.nav.teamsAndPeople" : "manage.nav.people")}</PageName>
        <div className="people-list">
                {view === "teams"
                    ? <PeopleList<Team> key="teams" {...common} table="event.teams" columns={teamColumns} identity="team" title={t("manage.people.view.teams")} rowId={item => item.id} rowLabel={item => item.name}
                        queryKey={[...key, "teams"]} fetch={(request: ListQuery) => teamPage(eventID, request, problems)} onRows={onTeamRows}
                        defs={teamDefs} rowActions={teamMenu} emptyLabel={t("manage.people.empty.teams")} emptyInitialLabel={t("manage.people.empty.noTeams")} />
                    : <PeopleList<Person> key="people" {...common} table="event.people" columns={personColumns} identity="who" title={t("manage.people.view.people")} rowId={p => p.id} rowLabel={label}
                        queryKey={[...key, "people"]} fetch={(request: ListQuery) => peoplePage(eventID, request, problems)}
                        defs={personDefs} rowActions={personMenu} emptyLabel={t("manage.people.empty.people")} emptyInitialLabel={t("manage.people.empty.noPeople")} />}
        </div>
        {dialog?.kind === "add" && <AddPeopleDialog eventID={eventID} teamMode={teamMode} team={dialog.team ? {ID: dialog.team.id, Name: dialog.team.name, Seats: dialog.team.seats} : null} onClose={() => setDialog(null)} onAdded={refresh} />}
        {dialog?.kind === "createTeams" && <NewTeamDialog eventID={eventID} onClose={() => setDialog(null)} onAdded={refresh} />}
        {dialog?.kind === "fix" && <FixRostersDialog eventID={eventID} team={dialog.team} onClose={() => setDialog(null)} onDone={refresh} />}
        {dialog?.kind === "email" && <ChangeEmailDialog eventID={eventID} person={dialog.person} onClose={() => setDialog(null)} onDone={async () => {toast.success(t("manage.people.done.emailChanged")); await refresh();}} />}
        {dialog?.kind === "code" && <SignInCodeDialog event={event} userID={dialog.person.id} name={label(dialog.person)} onClose={() => setDialog(null)} />}
        {dialog?.kind === "replace" && <ReplaceMemberDialog eventID={eventID} team={dialog.team} person={dialog.person} onClose={() => setDialog(null)} onDone={async () => {toast.success(t("manage.people.done.replaced")); await refresh();}} />}
        <ConfirmDialog open={!!confirm} onCancel={() => setConfirm(null)} tone="danger" busy={confirmBusy} error={confirmError || undefined}
            title={confirmTexts?.title ?? ""} description={confirmTexts?.description} subject={confirmTexts?.subject} confirmLabel={confirmTexts?.confirmLabel ?? ""} busyLabel={confirmTexts?.busyLabel ?? ""} onConfirm={() => void confirmed()} />
    </div>;
}

