"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import type {ParticipationMember} from "@/api/participationStats";
import {TeamRole, type TeamMember} from "@/api/eventTeams";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {BlockStates, Card} from "./participationBlocks";

export type MemberRow = {member: TeamMember; stats: ParticipationMember | undefined};

// The roster joined with each member's results; members with points first, invitees who have not accepted yet last.
export function memberRows(roster: readonly TeamMember[], stats: readonly ParticipationMember[]): MemberRow[] {
    const byUser = new Map(stats.filter(item => item.UserID).map(item => [item.UserID, item]));
    // A member gets the others without account ids: their results are matched by the name instead.
    const byName = new Map(stats.map(item => [item.Name, item]));
    return roster.map(member => ({member, stats: member.Pending ? undefined : (member.UserID && byUser.get(member.UserID)) || byName.get(member.DisplayName)}))
        .sort((a, b) => Number(a.member.Pending) - Number(b.member.Pending) || (b.stats?.Points ?? 0) - (a.stats?.Points ?? 0) || a.member.DisplayName.localeCompare(b.member.DisplayName, getLocale()));
}

// What each brought: the share of the team's points, of its solves where the points are not shown.
export function shares(rows: readonly MemberRow[], byPoints: boolean): (number | null)[] {
    const value = (row: MemberRow) => row.stats ? (byPoints ? row.stats.Points : row.stats.Solves) : 0;
    const total = rows.reduce((sum, row) => sum + value(row), 0);
    return rows.map(row => row.stats && total > 0 ? Math.round(value(row) / total * 100) : null);
}

export function MembersCard({event, roster, error, onRetry, stats, actions, roleLabels, count, max, byPoints = true, shared = true, children}: {
    event: PublicEventInfo; roster: TeamMember[] | undefined; error?: unknown; onRetry: () => void; stats: readonly ParticipationMember[];
    actions: (member: TeamMember) => React.ReactNode; roleLabels?: ReadonlyMap<string, string>;
    // The size of the team for the heading; `shared` off before the start: nothing is brought yet.
    count?: number; max?: number | null; byPoints?: boolean; shared?: boolean;
    // The invitation and whatever else stands under the roster.
    children?: React.ReactNode;
}) {
    const t = useT()
    const size = count === undefined ? "" : max ? t("participation.my.size", {count, max}) : String(count);
    const rows = roster ? memberRows(roster, stats) : [];
    const part = shares(rows, byPoints);
    const contributed = shared && part.some(value => value !== null);
    return <Card title={t("participation.team.members")} heading={t("participation.my.roster")} note={[size, contributed && t("participation.my.shareNote")].filter(Boolean).join(" · ")} flush>
        {!roster ? <BlockStates state={error ? "error" : "loading"} event={event} loadingLabel={t("participation.team.membersLoading")} errorMessage={t("participation.team.membersFailed")} emptyMessage="" onRetry={onRetry} error={error} height={200} />
            : <ul className="event-pp-roster">{rows.map(({member}, index) => <li key={member.UserID || `${index}:${member.DisplayName}`} className={member.Own ? "is-own" : undefined}>
                <div className="event-pp-roster__who">
                    <strong className="event-pp-table__name">{member.DisplayName}{roleLabels?.has(member.UserID) ? <span className="ib-tag ib-tag--role">{roleLabels.get(member.UserID)}</span> : member.Pending ? <span className="ib-tag ib-tag--warn">{t("participation.team.pending")}</span> : null}</strong>
                    {(member.Role === TeamRole.Captain || member.Own) && <small>{[member.Role === TeamRole.Captain && t("participation.team.captainMark"), member.Own && t("participation.team.you")].filter(Boolean).join(" · ")}</small>}
                </div>
                {contributed && part[index] !== null && <div className="event-pp-roster__share"><span>{part[index]}%</span><i aria-hidden="true" style={{"--share": `${part[index]}%`} as React.CSSProperties} /></div>}
                <div className="event-pp-roster__actions">{actions(member)}</div>
            </li>)}</ul>}
        {children}
    </Card>;
}
