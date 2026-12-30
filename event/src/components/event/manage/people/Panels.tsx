"use client";

import Link from "next/link";
import {useQuery} from "@tanstack/react-query";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {ArrowLeftRight, Ban, Crown, Eye, EyeOff, KeyRound, Mail, MoreHorizontal, Pencil, Repeat, Send, ShieldCheck, ShieldOff, Trash2, Trophy, UserMinus, UserPlus, Users, type LucideIcon} from "lucide-react";
import {getManageParticipantForm} from "@/api/manageParticipantForm";
import {getManageTeamFields} from "@/api/manageTeamFields";
import {getManageTeamProfile} from "@/api/manageTeams";
import {EventSelect} from "@/components/ui/EventSelect";
import {useT} from "@/i18n/useT";
import {tPlural} from "@/i18n/t";
import {formatDateTime} from "@/utils/dateTime";
import {PageMenu} from "@ui/page/PageMenu";
import {PanelBlock} from "./PanelBlock";
import {PanelFields} from "./PanelFields";
import {Sign} from "./Sign";
import {personLabel as label} from "./peoplePages";
import {teamAdmission, type Person, type Team} from "./peopleModel";
import "./panel.css";

export type May = {person: boolean; revoke: boolean; team: boolean; teamRemove: boolean; journal: boolean; attempts: boolean};

/** The mark left of the title: the initials of a person, or the sign of a team. */
export function PanelMark({name}: {name?: string}) {
    const initials = (name ?? "").split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map(word => word[0]).join("").toUpperCase();
    return <span className={name === undefined ? "people-mark people-mark--team" : "people-mark"} aria-hidden="true">{name === undefined ? <Users size={20} /> : initials || "?"}</span>;
}

// The rest of what can be done with the person of the panel.
export function PersonMenu({onCode, onRevoke}: {onCode?: () => void; onRevoke?: () => void}) {
    const t = useT()
    return <PageMenu label={t("manage.people.panel.actions")} items={[
        ...(onCode ? [{key: "code", label: t("manage.signInCode.action"), icon: KeyRound, onSelect: onCode}] : []),
        ...(onRevoke ? [{key: "revoke", label: t("manage.people.action.revoke"), icon: Ban, danger: true, onSelect: onRevoke}] : []),
    ]} />;
}

export function TeamMenu({team, may, busy, onAdmit, onHidden, onDelete}: {team: Team; may: May; busy: boolean; onAdmit: (manually: boolean) => void; onHidden: (hidden: boolean) => void; onDelete: () => void}) {
    const t = useT()
    const admission = teamAdmission(team);
    return <PageMenu label={t("manage.people.panel.actions")} items={[
        ...(may.team && admission === "not" ? [{key: "admit", label: t("manage.people.action.admit"), icon: ShieldCheck, disabled: busy, onSelect: () => onAdmit(true)}] : []),
        ...(may.team && admission === "manual" ? [{key: "unadmit", label: t("manage.people.action.unadmit"), icon: ShieldOff, disabled: busy, onSelect: () => onAdmit(false)}] : []),
        ...(may.team ? [{key: "hidden", label: t(team.hidden ? "manage.people.team.show" : "manage.people.team.hidden"), icon: team.hidden ? Eye : EyeOff, onSelect: () => onHidden(!team.hidden)}] : []),
        ...(may.teamRemove ? [{key: "delete", label: t("manage.people.action.deleteTeam"), icon: Trash2, danger: true, onSelect: onDelete}] : []),
    ]} />;
}

function CaptainMark() {
    const t = useT()
    return <span className="people-cap"><Crown size={14} aria-hidden="true" />{t("manage.people.captain")}</span>;
}

type RowAction = {key: string; label: string; icon: LucideIcon; danger?: boolean; disabled?: boolean; onSelect: () => void};

// A row of a person or a team in the panel: what is done with it often shows as signs on hover; «⋯» has it all.
function Acts({name, quick, replace, move, teams}: {name: string; quick: RowAction[]; replace?: () => void; move?: (teamID: string) => void; teams?: Team[]}) {
    const t = useT()
    const all: RowAction[] = [...quick, ...(replace ? [{key: "replace", label: t("manage.people.action.replace"), icon: Repeat, onSelect: replace}] : [])];
    const moveLabel = t("manage.people.moveTo");
    const targets = <DropdownMenu.Content className="ib-listbox people-teams" sideOffset={4} align="end" collisionPadding={16}>
        {(teams ?? []).map(team => <DropdownMenu.Item key={team.id} className="ib-listbox__opt" onSelect={() => move?.(team.id)}>{team.name}</DropdownMenu.Item>)}
    </DropdownMenu.Content>;
    if (!all.length && !move) return null;
    return <span className="people-row__acts">
        {move && !!teams?.length && <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger className="ib-icon-btn ib-icon-btn--sm people-row__quick" type="button" aria-label={moveLabel}><ArrowLeftRight size={16} aria-hidden="true" /></DropdownMenu.Trigger>
            <DropdownMenu.Portal>{targets}</DropdownMenu.Portal>
        </DropdownMenu.Root>}
        {quick.map(action => <Sign key={action.key} label={action.label} icon={action.icon} className={`people-row__quick${action.danger ? " ib-btn--danger-icon" : ""}`} disabled={action.disabled} onClick={action.onSelect} />)}
        <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger className="ib-icon-btn ib-icon-btn--sm" type="button" aria-label={t("manage.people.menu", {name})}><MoreHorizontal size={16} aria-hidden="true" /></DropdownMenu.Trigger>
            <DropdownMenu.Portal><DropdownMenu.Content className="ib-page-menu" align="end" sideOffset={4} collisionPadding={8}>
                {all.map(action => <DropdownMenu.Item key={action.key} className="ib-page-menu__item" data-danger={action.danger || undefined} disabled={action.disabled} onSelect={action.onSelect}><action.icon size={16} aria-hidden="true" />{action.label}</DropdownMenu.Item>)}
                {move && !!teams?.length && <DropdownMenu.Sub>
                    <DropdownMenu.SubTrigger className="ib-page-menu__item"><ArrowLeftRight size={16} aria-hidden="true" />{moveLabel}</DropdownMenu.SubTrigger>
                    <DropdownMenu.Portal><DropdownMenu.SubContent className="ib-listbox people-teams" collisionPadding={16}>
                        {teams.map(team => <DropdownMenu.Item key={team.id} className="ib-listbox__opt" onSelect={() => move(team.id)}>{team.name}</DropdownMenu.Item>)}
                    </DropdownMenu.SubContent></DropdownMenu.Portal>
                </DropdownMenu.Sub>}
            </DropdownMenu.Content></DropdownMenu.Portal>
        </DropdownMenu.Root>
    </span>;
}

export function PersonPanel({eventID, onSaved, person, team, teams, busy, teamMode, may, onApprove, onReject, onResend, onEmail, onMove, onCaptain, onRemove, onReplace}: {
    eventID: string; onSaved: () => Promise<void>; person: Person; team: Team | null; teams: Team[]; busy: boolean; teamMode: boolean; may: May; onApprove: () => void; onReject: () => void; onResend: () => void; onEmail: () => void; onMove: (teamID: string) => void;
    onCaptain: (team: Team) => void; onRemove: (team: Team) => void; onReplace: (team: Team) => void;
}) {
    const t = useT()
    const invited = person.state === "invited";
    const abnormalMail = invited && (person.mail === "failed" || person.mail === "waiting" || person.mail === "deferred" || person.mail === "skipped" || person.mail === "none");
    const form = useQuery({queryKey: ["event-management-participant-form", eventID], queryFn: () => getManageParticipantForm(eventID), enabled: !invited, refetchOnWindowFocus: false});
    const others = teams.filter(item => item.id !== person.teamID);
    const mailLine = abnormalMail ? t(`manage.people.mailNote.${person.mail === "deferred" ? "waiting" : person.mail}`, {email: person.email})
        : person.invitedAt ? t("manage.people.mail.sentAt", {date: formatDateTime(person.invitedAt)}) : "";
    const movable = person.teamID ? may.person : may.team;
    return <>
        {person.state === "application" && <div className="people-main">
            {may.person && <button className="ib-btn ib-btn--primary" type="button" disabled={busy} onClick={onApprove}>{t("manage.people.action.approve")}</button>}
            {may.revoke && <button className="ib-btn" type="button" onClick={onReject}>{t("manage.people.action.reject")}</button>}
        </div>}
        {invited && (mailLine || may.person) && <PanelBlock id="person-mail" icon={Mail} title={t("manage.people.panel.mail")}
            action={may.person && <span className="people-block__signs"><Sign label={t("manage.people.action.resend")} icon={Send} disabled={busy} onClick={onResend} /><Sign label={t("manage.people.action.changeEmail")} icon={Pencil} onClick={onEmail} /></span>}>
            {mailLine && <p>{mailLine}</p>}
        </PanelBlock>}
        {teamMode && <PanelBlock id="person-team" icon={Users} title={t("manage.people.col.team")} sum={team?.name}>
            {team ? <div className="people-row">
                <PanelMark />
                <span className="people-row__who"><span className="people-row__line"><b>{team.name}</b>{person.captain && <CaptainMark />}</span><small>{t("manage.people.panel.size", {count: team.seats})}</small></span>
                {person.state === "member" && <Acts name={team.name} teams={others} move={movable ? onMove : undefined} replace={may.person ? () => onReplace(team) : undefined} quick={[
                    ...(!person.captain && may.team ? [{key: "captain", label: t("manage.people.action.makeCaptain"), icon: Crown, disabled: busy, onSelect: () => onCaptain(team)}] : []),
                    ...(!person.captain && may.teamRemove ? [{key: "remove", label: t("manage.people.action.removeFromTeam"), icon: UserMinus, danger: true, onSelect: () => onRemove(team)}] : []),
                ]} />}
            </div> : movable ? <EventSelect ariaLabel={t("manage.people.addTo")} value="" options={others.map(item => ({value: item.id, label: item.name}))} placeholder={t("manage.people.chooseTeam")} disabled={busy || !others.length} onValueChange={value => value && onMove(value)} />
                : <p>{t("manage.people.noTeam")}</p>}
        </PanelBlock>}
        {!invited && <PanelFields key={person.id} eventID={eventID} scope="participant" subjectID={person.id} title={t("manage.people.panel.answers")} source={form} answers={person.answers} erased={person.erased} canEdit={may.person} onSaved={onSaved} />}
        {may.attempts && person.state === "member" && <PanelBlock id="person-results" icon={Trophy} title={t("manage.people.panel.results")}>
            <Link className="ib-link" href={`/manage/attempts?tab=attempts&participantId=${encodeURIComponent(person.id)}`}>{t("manage.people.action.attempts")}</Link>
        </PanelBlock>}
    </>;
}

export function TeamPanel({eventID, team, teams, busy, may, onSaved, onForm, onOpenPerson, onAdd, onCaptain, onReplace, onMove, onRemove}: {
    eventID: string; team: Team; teams: Team[]; busy: string[]; may: May; onSaved: () => Promise<void>; onForm: () => void; onOpenPerson: (id: string) => void; onAdd: () => void; onCaptain: (person: Person) => void; onReplace: (person: Person) => void; onMove: (person: Person, teamID: string) => void; onRemove: (person: Person) => void;
}) {
    const t = useT()
    const form = useQuery({queryKey: ["event-management-team-fields", eventID], queryFn: () => getManageTeamFields(eventID), refetchOnWindowFocus: false});
    const profile = useQuery({queryKey: ["event-management-team-profile", eventID, team.id], queryFn: () => getManageTeamProfile(eventID, team.id), refetchOnWindowFocus: false, retry: false});
    const results = profile.data?.Results;
    const people = [...team.members, ...team.pending];
    const others = teams.filter(item => item.id !== team.id);
    const addLabel = t("manage.people.action.addToTeam");
    return <>
        {!team.formed && !team.reopened && may.team && <div className="people-main"><button className="ib-btn ib-btn--primary" type="button" onClick={onForm}>{t("manage.people.action.form")}</button></div>}
        <PanelBlock id="team-members" icon={Users} title={t("manage.people.col.members")} sum={String(people.length)}
            action={may.person && <Sign label={addLabel} icon={UserPlus} onClick={onAdd} />}>
            {people.length === 0 && <p className="people-note">{t("manage.people.team.empty")}</p>}
            {people.map(member => {
                const captain = member.id === team.captainID;
                return <div className="people-row" key={member.id}>
                    <PanelMark name={label(member)} />
                    <span className="people-row__who"><span className="people-row__line"><button className={`people-name${member.state === "invited" ? " people-none" : ""}`} type="button" onClick={() => onOpenPerson(member.id)}>{label(member)}</button>
                        {captain && <CaptainMark />}</span>
                        <small>{member.state === "invited" ? t("manage.people.state.invited") : member.name && member.name !== member.email ? member.email : ""}</small></span>                    {member.state === "member" && <Acts name={label(member)} teams={others} move={may.person ? teamID => onMove(member, teamID) : undefined} replace={may.person ? () => onReplace(member) : undefined} quick={[
                        ...(!captain && may.team ? [{key: "captain", label: t("manage.people.action.makeCaptain"), icon: Crown, disabled: busy.includes(member.id), onSelect: () => onCaptain(member)}] : []),
                        ...(!captain && may.teamRemove ? [{key: "remove", label: t("manage.people.action.removeFromTeam"), icon: UserMinus, danger: true, onSelect: () => onRemove(member)}] : []),
                    ]} />}
                </div>;
            })}
        </PanelBlock>
        <PanelFields key={team.id} eventID={eventID} scope="team" subjectID={team.id} title={t("manage.people.panel.data")} source={form} answers={team.fields} erased={team.erasedFields} canEdit={may.team} team={{name: team.name, hidden: team.hidden}} onSaved={onSaved} />
        {(results || may.attempts) && <PanelBlock id="team-results" icon={Trophy} title={t("manage.people.panel.results")} sum={results ? tPlural("manage.people.results.points", results.Points) : undefined}>
            {results && <p>{[results.Rank !== null ? t("manage.people.results.place", {place: results.Rank}) : "", tPlural("manage.people.results.points", results.Points), t("manage.people.results.solved", {count: results.Solved})].filter(Boolean).join(" · ")}</p>}
            <p className="people-links">{results && <Link className="ib-link" href="/manage/results/table">{t("manage.people.results.open")}</Link>}
                {may.attempts && <Link className="ib-link" href={`/manage/attempts?tab=attempts&teamId=${encodeURIComponent(team.id)}`}>{t("manage.people.action.teamAttempts")}</Link>}</p>
        </PanelBlock>}
    </>;
}
