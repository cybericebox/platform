"use client";

import { useT } from "@/i18n/useT"
import type {UsageUser} from "@/api/manageAnalyticsUsage";
import {t} from "@/i18n/t";
import {formatCount, formatDateTime, formatDuration, noValue} from "../analyticsFormat";
import "../analyticsUsage.css";

export type UsageState = "online" | "offline" | "never";

// The connection state comes from the last handshake alone (the server decides «online»), never from traffic.
export const usageState = (user: UsageUser): UsageState => user.VPN.Online ? "online" : user.VPN.LastHandshakeAt ? "offline" : "never";

export const memberName = (user: UsageUser) => user.UserName || t("manage.analytics.usage.unnamed");

// The last VPN sessions of one participant and the laboratory of each task they reached.
export function MemberDetail({user}: {user: UsageUser}) {
    const t = useT()
    return <div className="event-usage__detail">
        <section aria-label={t("manage.analytics.usage.detail.sessions")}>
            <h3>{t("manage.analytics.usage.detail.sessions")}</h3>
            {user.VPN.Recent.length === 0 ? <p className="event-manage-table__dim">{t("manage.analytics.usage.detail.noSessions")}</p> : <ul>
                {user.VPN.Recent.map(session => <li key={session.StartedAt}>
                    {t("manage.analytics.usage.detail.session", {from: formatDateTime(session.StartedAt), to: formatDateTime(session.EndedAt), time: formatDuration(session.Seconds)})}
                </li>)}
            </ul>}
            {user.VPN.Sessions > user.VPN.Recent.length && <p className="event-manage-table__dim">{t("manage.analytics.usage.detail.moreSessions", {count: user.VPN.Sessions - user.VPN.Recent.length})}</p>}
        </section>
        <section aria-label={t("manage.analytics.usage.detail.labs")}>
            <h3>{t("manage.analytics.usage.detail.labs")}</h3>
            {user.Labs.length === 0 ? <p className="event-manage-table__dim">{t("manage.analytics.usage.detail.noLabs")}</p> : <table className="event-usage__labs">
                <thead><tr>
                    <th scope="col">{t("manage.analytics.usage.detail.task")}</th>
                    <th scope="col">{t("manage.analytics.usage.detail.access")}</th>
                    <th scope="col">{t("manage.analytics.usage.detail.requests")}</th>
                    <th scope="col">{t("manage.analytics.usage.detail.last")}</th>
                </tr></thead>
                <tbody>{user.Labs.map(lab => <tr key={`${lab.ChallengeID}:${lab.Surface}`}>
                    <td>{lab.Task || noValue}</td>
                    <td>{t(`manage.analytics.usage.surface.${lab.Surface}`)}</td>
                    <td><span>{lab.Attempts === null ? noValue : formatCount(lab.Attempts)}</span>
                        {lab.Surface === "vpn" && lab.LabInitiatedAttempts > 0 && <p className="event-manage-table__dim">
                            {t("manage.analytics.usage.detail.labInitiated", {count: formatCount(lab.LabInitiatedAttempts)})}
                        </p>}
                    </td>
                    <td className="event-manage-table__nowrap">{formatDateTime(lab.LastAt)}</td>
                </tr>)}</tbody>
            </table>}
        </section>
    </div>;
}
