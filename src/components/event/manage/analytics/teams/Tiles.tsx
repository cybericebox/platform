"use client";

import type {AnalyticsStands as Stands} from "@/api/manageAnalyticsStands";
import type {AnalyticsUsage as Usage} from "@/api/manageAnalyticsUsage";
import {t} from "@/i18n/t";
import {formatBytes, formatCount, formatDuration} from "../analyticsFormat";
import {AnalyticsStat, AnalyticsStatGrid} from "../AnalyticsStat";

// The totals of the stands and of the connections, above the table.
export function UsageTiles({usage}: {usage: Usage}) {
    const s = usage.Summary;
    return <AnalyticsStatGrid label={t("manage.analytics.usage.stats.label")}>
        <AnalyticsStat label={t("manage.analytics.usage.stat.online")} value={formatCount(s.OnlineNow)} note={t("manage.analytics.usage.stat.onlineNote", {users: s.Users})} hint={t("manage.analytics.usage.stat.onlineHint")} />
        <AnalyticsStat label={t("manage.analytics.usage.stat.connected")} value={formatCount(s.VPNUsers)} note={t("manage.analytics.usage.stat.connectedNote", {sessions: s.Sessions})} hint={t("manage.analytics.usage.stat.connectedHint")} />
        <AnalyticsStat label={t("manage.analytics.usage.stat.time")} value={formatDuration(s.OnlineSeconds)} hint={t("manage.analytics.usage.stat.timeHint")} />
        <AnalyticsStat label={t("manage.analytics.usage.stat.traffic")} value={formatBytes(s.RxBytes + s.TxBytes)} note={t("manage.analytics.usage.stat.trafficNote", {rx: formatBytes(s.RxBytes), tx: formatBytes(s.TxBytes)})} hint={t("manage.analytics.usage.stat.trafficHint")} />
    </AnalyticsStatGrid>;
}

export function StandsTiles({stands, teamMode}: {stands: Stands; teamMode: boolean}) {
    const s = stands.Summary;
    const median = s.DeployMedianSeconds;
    return <AnalyticsStatGrid label={t("manage.analytics.stands.stats.label")}>
        <AnalyticsStat label={t("manage.analytics.stands.stat.ready")} value={`${formatCount(s.Ready)} / ${formatCount(s.Teams)}`} note={t("manage.analytics.stands.stat.readyNote", {creating: s.Creating, notDeployed: s.NotDeployed})} hint={t(teamMode ? "manage.analytics.stands.stat.readyHint" : "manage.analytics.stands.stat.readyHintSolo")} />
        <AnalyticsStat label={t("manage.analytics.stands.stat.failed")} value={formatCount(s.Failed)} hint={t(teamMode ? "manage.analytics.stands.stat.failedHint" : "manage.analytics.stands.stat.failedHintSolo")} />
        <AnalyticsStat label={t("manage.analytics.stands.stat.deploy")} value={formatDuration(median)} note={median === null ? undefined : t("manage.analytics.stands.stat.deployNote", {avg: formatDuration(s.DeployAvgSeconds), max: formatDuration(s.DeployMaxSeconds)})} hint={t("manage.analytics.stands.stat.deployHint")} />
        <AnalyticsStat label={t("manage.analytics.stands.stat.failures")} value={formatCount(s.Failures)} note={t("manage.analytics.stands.stat.failuresNote", {count: s.Unresolved})} hint={t("manage.analytics.stands.stat.failuresHint")} />
        <AnalyticsStat label={t("manage.analytics.stands.stat.recovery")} value={formatDuration(s.RecoveryAvgSeconds)} note={s.RecoveryMaxSeconds === null ? undefined : t("manage.analytics.stands.stat.recoveryNote", {max: formatDuration(s.RecoveryMaxSeconds)})} hint={t("manage.analytics.stands.stat.recoveryHint")} />
        <AnalyticsStat label={t("manage.analytics.stands.stat.restarts")} value={formatCount(s.Restarts)} hint={t(teamMode ? "manage.analytics.stands.stat.restartsHint" : "manage.analytics.stands.stat.restartsHintSolo")} />
        <AnalyticsStat label={t(teamMode ? "manage.analytics.stands.stat.vpn" : "manage.analytics.stands.stat.vpnSolo")} value={formatCount(s.VPNTeams)} note={t("manage.analytics.stands.stat.vpnNote", {sessions: s.VPNSessions, traffic: formatBytes(s.VPNRxBytes + s.VPNTxBytes)})} hint={t(teamMode ? "manage.analytics.stands.stat.vpnHint" : "manage.analytics.stands.stat.vpnHintSolo")} />
    </AnalyticsStatGrid>;
}
