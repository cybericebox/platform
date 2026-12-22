"use client";

import {Fragment, useState} from "react";
import {ChevronDown, ChevronRight} from "lucide-react";
import type {AnalyticsPeriod} from "@/api/manageAnalytics";
import type {StandTeam} from "@/api/manageAnalyticsStands";
import type {UsageUser} from "@/api/manageAnalyticsUsage";
import {t} from "@/i18n/t";
import {formatBytes, formatCount, formatCpu, formatDateTime, formatDuration, noValue} from "../analyticsFormat";
import {ScoreBlock} from "../blocks/ScoreBlock";
import {LastActivity} from "../../LastActivity";
import {standReasonLabel} from "../../standStatus";
import {useModeText} from "../modeText";
import {MemberDetail, memberName, usageState} from "./MemberDetail";
import type {TeamRow} from "./teamsModel";

// The stand of one team over the period: deploy, failures and recovery, resource peaks and the VPN.
function StandFacts({stand}: {stand: StandTeam}) {
    const facts: [string, string][] = [
        [t("manage.analytics.stands.col.deploy"), `${formatDuration(stand.DeploySeconds)}${stand.Generations > 1 ? ` ${t("manage.analytics.stands.redeploys", {count: stand.Generations - 1})}` : ""}`],
        [t("manage.analytics.stands.col.recovery"), stand.RecoveryAvgSeconds === null ? noValue : t("manage.analytics.stands.recoveryCell", {avg: formatDuration(stand.RecoveryAvgSeconds), max: formatDuration(stand.RecoveryMaxSeconds)})],
        [t("manage.analytics.stands.col.cpu"), stand.Resources.Devices === 0 ? noValue : formatCpu(stand.Resources.PeakCPUMillicores)],
        [t("manage.analytics.stands.col.memory"), stand.Resources.Devices === 0 ? noValue : formatBytes(stand.Resources.PeakMemoryBytes)],
        [t("manage.analytics.stands.col.restarts"), stand.Resources.Devices === 0 ? noValue : formatCount(stand.Resources.Restarts)],
        [t("manage.analytics.stands.col.vpn"), stand.VPN.Sessions === 0 ? t("manage.analytics.stands.vpn.none")
            : `${t("manage.analytics.stands.vpn.users", {users: stand.VPN.Users, members: stand.VPN.Members})} · ${t("manage.analytics.stands.vpn.traffic", {time: formatDuration(stand.VPN.Seconds), traffic: formatBytes(stand.VPN.RxBytes + stand.VPN.TxBytes)})}`],
    ];
    return <section className="event-analytics-teams__facts" aria-label={t("manage.analytics.teams.col.stand")}>
        <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        {stand.Failures.length > 0 && <ul>{stand.Failures.slice(0, 5).map(failure => <li key={`${failure.At}:${failure.Task}`}>
            {[formatDateTime(failure.At), failure.Source === "lab" ? t("manage.analytics.stands.failure.lab", {task: failure.Task}) : t("manage.analytics.stands.failure.stand"),
                failure.Reason ? standReasonLabel(failure.Reason) : "",
                failure.RecoverySeconds === null ? t("manage.analytics.stands.failure.open") : t("manage.analytics.stands.failure.recovered", {time: formatDuration(failure.RecoverySeconds)})].filter(Boolean).join(" · ")}
        </li>)}</ul>}
    </section>;
}

function Members({users}: {users: UsageUser[]}) {
    const [open, setOpen] = useState<string | null>(null);
    return <section aria-label={t("manage.analytics.teams.members")}>
        <h3>{t("manage.analytics.teams.members")}</h3>
        <div className="event-analytics-teams__members"><table className="event-usage__labs">
            <thead><tr>
                <th scope="col">{t("manage.analytics.usage.col.participant")}</th>
                <th scope="col">{t("manage.analytics.usage.col.state")}</th>
                <th scope="col">{t("manage.analytics.usage.col.seen")}</th>
                <th scope="col">{t("manage.analytics.usage.col.lab")}</th>
                <th scope="col">{t("manage.analytics.usage.col.sessions")}</th>
                <th scope="col">{t("manage.analytics.usage.col.time")}</th>
                <th scope="col">{t("manage.analytics.usage.col.traffic")}</th>
            </tr></thead>
            <tbody>{users.map(user => {
                const expanded = open === user.UserID;
                const Chevron = expanded ? ChevronDown : ChevronRight;
                return <Fragment key={user.UserID}>
                    <tr>
                        <td><button className="event-usage__toggle" type="button" aria-expanded={expanded} aria-label={t("manage.analytics.usage.toggle", {name: memberName(user)})}
                            onClick={() => setOpen(expanded ? null : user.UserID)}><Chevron size={16} aria-hidden="true" /></button> {memberName(user)}</td>
                        <td><span className={`ib-tag ib-tag--sm${user.VPN.Online ? " ib-tag--ok" : ""}`}>{t(`manage.analytics.usage.state.${usageState(user)}`)}</span></td>
                        <td className="event-manage-table__nowrap"><LastActivity at={user.LastSeenAt} /></td>
                        <td className="event-manage-table__nowrap"><LastActivity at={user.LastLabAt} /></td>
                        <td>{user.VPN.Sessions === 0 ? noValue : formatCount(user.VPN.Sessions)}</td>
                        <td className="event-manage-table__nowrap">{user.VPN.Sessions === 0 ? noValue : formatDuration(user.VPN.Seconds)}</td>
                        <td className="event-manage-table__nowrap">{user.VPN.Sessions === 0 ? noValue : formatBytes(user.VPN.RxBytes + user.VPN.TxBytes)}</td>
                    </tr>
                    {expanded && <tr><td colSpan={7}><MemberDetail user={user} /></td></tr>}
                </Fragment>;
            })}</tbody>
        </table></div>
    </section>;
}

// What a row opens: the score of this one team, its stand, and its members. A participant of an individual event has
// no members: their own connection and laboratories stand in that place.
export function TeamDetail({row, period, infrastructure}: {row: TeamRow; period: AnalyticsPeriod; infrastructure: boolean}) {
    const {teamMode} = useModeText();
    const own = row.users[0];
    return <div className="event-analytics-teams__detail">
        <ScoreBlock period={period} team={row.id} />
        {infrastructure && row.stand && <StandFacts stand={row.stand} />}
        {teamMode ? row.users.length > 0 && <Members users={row.users} /> : own && <MemberDetail user={own} />}
    </div>;
}
