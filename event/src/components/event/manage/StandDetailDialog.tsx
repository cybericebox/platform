"use client";

import {savedToast} from "@/components/ui/feedback";
import { useT } from "@/i18n/useT"
import {Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode} from "react";
import {keepPreviousData, useQuery} from "@tanstack/react-query";
import {RotateCcw, TriangleAlert, Wrench} from "lucide-react";
import {toast} from "react-hot-toast";
import {toastFailure} from "@/components/ui/toastApiError";
import {isOverloadOrRateLimit} from "@/api/apiErrors";
import {
    getStandDetail, resetStandDevice, setStandDeviceRescue, standErrorMessage,
    type LiveDevice, type StandDetailLab, type StandDetail,
} from "@/api/manageLabs";
import type {ManagedGroupView, ManagedLabView} from "@/api/labObservations";
import {AllocationFacts} from "@/components/event/manage/resources/ResourceObservationFacts";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {Details} from "@ui/page/Details";
import {PanelBlock} from "@/components/event/manage/people/PanelBlock";
import "@/components/event/manage/people/panel.css";
import {agoText, deviceStateLabel, failureReasonLabel, queueLineStaff, sizeText, standReasonText} from "@/components/event/labLive";
import {hasCurrentLabAllocation, hasCurrentLabObservation, labStatusLabel, labStatusTone, standTeamName} from "@/components/event/manage/standStatus";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventSwitch} from "@/components/ui/EventSwitch";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {formatDateTime} from "@/utils/dateTime";

function Failure({device}: {device: LiveDevice}) {
    const t = useT()
    const failure = device.Scheduling?.Failure;
    if (!failure) return null;
    return <div className="event-stands__failure" role="alert">
        <strong><TriangleAlert size={14} aria-hidden="true" />{t("lab.live.failure.title", {reason: failureReasonLabel(failure.Reason)})}</strong>
        {failure.RestartCount > 0 && <small>{t("lab.live.failure.restarts", {count: failure.RestartCount})}</small>}
        {failure.Message && <small className="event-stands__error">{t("lab.live.failure.message", {message: failure.Message})}</small>}
    </div>;
}

// Rescue answers at once and saves through a queue, so quick changes never race and nothing is
// disabled while a save is pending; a failure rolls the switch back and shows a toast.
function DeviceRow({eventID, teamID, challengeID, device, canManage, target}: {eventID: string; teamID: string; challengeID: string; device: LiveDevice; canManage: boolean; target: string}) {
    const t = useT()
    const snapshot = device.Snapshot;
    const latest = useRef({canManage, target});
    useLayoutEffect(() => {
        latest.current = {canManage, target};
        return () => {latest.current = {canManage: false, target};};
    }, [canManage, target]);
    const isCurrentTarget = () => latest.current.canManage && latest.current.target === target;
    const [override, setOverride] = useState<{target: string; value: boolean} | null>(null);
    const queue = useRef<Promise<void>>(Promise.resolve());
    const waiting = useRef(0);
    const [resetTarget, setResetTarget] = useState<string | null>(null);
    const [resetting, setResetting] = useState(false);
    const [resetError, setResetError] = useState("");

    // The server caught up with the choice: show what it says again.
    const rescueNow = snapshot?.Rescue;
    useEffect(() => {
        if (waiting.current === 0 && override !== null && override.target === target && override.value === rescueNow) setOverride(null);
    }, [rescueNow, override, target]);
    const rescue = (override?.target === target ? override.value : null) ?? snapshot?.Rescue ?? false;

    function toggleRescue(enable: boolean) {
        if (!isCurrentTarget()) return;
        setOverride({target, value: enable});
        waiting.current += 1;
        queue.current = queue.current.then(() => {
            if (isCurrentTarget()) return setStandDeviceRescue(eventID, teamID, challengeID, device.Name, enable);
        }).then(
            () => {waiting.current -= 1; if (isCurrentTarget()) savedToast(t, "saved.rescue");},
            failure => {
                waiting.current -= 1;
                if (!isCurrentTarget()) return;
                if (waiting.current === 0) setOverride(null);
                toastFailure(failure, standErrorMessage(failure, t("manage.labs.detail.rescueFailed")));
            },
        );
    }

    async function reset() {
        if (!isCurrentTarget()) return;
        setResetting(true);
        setResetError("");
        try {
            await resetStandDevice(eventID, teamID, challengeID, device.Name);
            if (!isCurrentTarget()) return;
            setResetTarget(null);
            toast.success(t("manage.labs.detail.resetDone"));
        } catch (failure) {if (isCurrentTarget()) setResetError(standErrorMessage(failure, t("manage.labs.detail.resetFailed")));}
        finally {setResetting(false);}
    }

    return <li className="event-stands__device">
        <div className="event-stands__device-head">
            <strong>{device.Name}</strong>
            <span className={`event-stands__status is-${device.Ready ? "ok" : device.Scheduling?.Failure ? "danger" : "progress"}`}>{deviceStateLabel(device)}</span>
            {snapshot?.Warning && <span className="event-stands__status is-progress">{t("lab.live.snapshot.warning")}</span>}
        </div>
        <Failure device={device} />
        {snapshot && <div className="event-stands__snapshot">
            <small>{snapshot.LastSnapshotAt ? t("lab.live.snapshot.saved", {time: agoText(snapshot.LastSnapshotAt)}) : t("lab.live.snapshot.none")}</small>
            {snapshot.RestoredAt && <small>{t("lab.live.snapshot.restored", {time: agoText(snapshot.RestoredAt)})}</small>}
            {snapshot.SizeBytes > 0 && <small>{t("lab.live.snapshot.size", {size: sizeText(snapshot.SizeBytes)})}</small>}
            {snapshot.Warning && <small className="event-stands__error">{snapshot.Warning}</small>}
            {canManage && <div className="event-stands__device-actions">
                <EventSwitch checked={rescue} onCheckedChange={toggleRescue} label={t("lab.live.rescue")} />
                <EventTooltip content={t("lab.live.rescueHelp")}>{id => <span className="event-stands__help" tabIndex={0} aria-label={t("lab.live.rescueHelp")} aria-describedby={id}>?</span>}</EventTooltip>
                <button className="ib-btn ib-btn--sm" type="button" onClick={() => {setResetError(""); setResetTarget(target);}}><RotateCcw size={14} aria-hidden="true" />{t("lab.live.reset")}</button>
            </div>}
            {rescue && <p className="event-manage-notice" role="status">{t("lab.live.rescueBanner")}</p>}
        </div>}
        <ConfirmDialog open={resetTarget === target && canManage} tone="danger" busy={resetting} busyLabel={t("common.busy.resetting")} error={resetError} title={t("lab.live.resetTitle")} description={t("lab.live.resetDescription")}
            confirmLabel={t("lab.live.reset")} onCancel={() => setResetTarget(null)} onConfirm={() => void reset()} />
    </li>;
}

export function ManagedLabFacts({lab, stale = false}: {lab: ManagedLabView; stale?: boolean}) {
    const t = useT()
    const current = !stale && hasCurrentLabObservation(lab);
    return <section data-lab-id={lab.ID} aria-label={t("manage.labs.lifecycle.title")}>
        {lab.ClosedAt && <p role="status">{t(`manage.labs.lifecycle.closed.${lab.CloseReason ?? "event"}`)}</p>}
        <dl className="event-resources__facts">
            <div><dt>{t("manage.labs.lifecycle.desired")}</dt><dd>{t(`manage.labs.lifecycle.desired.${lab.DesiredState}`)}</dd></div>
            <div><dt>{t("manage.labs.lifecycle.actual")}</dt><dd>{t(`manage.labs.lifecycle.actual.${current ? lab.ActualState : "Unknown"}`)}</dd></div>
            {lab.SnapshotPolicy && <div><dt>{t("manage.labs.lifecycle.snapshotPolicy")}</dt><dd>{t(`manage.labs.lifecycle.policy.${lab.SnapshotPolicy}`)}</dd></div>}
            <div><dt>{t("manage.labs.lifecycle.stoppedAt")}</dt><dd>{lab.ActualStoppedAt && Number.isFinite(Date.parse(lab.ActualStoppedAt)) ? formatDateTime(lab.ActualStoppedAt) : t("manage.labs.lifecycle.unknown")}</dd></div>
            <div><dt>{t("manage.labs.lifecycle.snapshot")}</dt><dd>{t(`manage.labs.lifecycle.snapshot.${current ? lab.SnapshotState : "Unknown"}`)}</dd></div>
            <div><dt>{t("manage.labs.lifecycle.observation")}</dt><dd>{t(current ? "manage.labs.lifecycle.current" : "manage.labs.lifecycle.unknown")}</dd></div>
        </dl>
        {lab.FailureMessage && <p className="event-stands__error" role="status">{standReasonText(lab.FailureMessage)}</p>}
        <AllocationFacts resources={lab.Resources} current={!stale && hasCurrentLabAllocation(lab)} />
    </section>;
}

export function ManagedGroupFacts({group, stale = false}: {group: ManagedGroupView; stale?: boolean}) {
    const t = useT()
    const current = !stale && group.Revision === group.ObservedRevision && group.AgentUID.trim() !== "" && group.ObservedAt !== null && Number.isFinite(Date.parse(group.ObservedAt));
    return <section data-group-name={group.Name} aria-label={t("manage.labs.group.title")}>
        <h3>{t("manage.labs.group.title")}</h3>
        <dl className="event-resources__facts">
            <div><dt>{t("manage.labs.lifecycle.desired")}</dt><dd>{t(`manage.labs.lifecycle.desired.${group.DesiredState}`)}</dd></div>
            <div><dt>{t("manage.labs.lifecycle.actual")}</dt><dd>{t(`manage.labs.lifecycle.actual.${group.ActualState}`)}</dd></div>
            <div><dt>{t("manage.labs.lifecycle.observation")}</dt><dd>{t(current ? "manage.labs.lifecycle.current" : "manage.labs.lifecycle.unknown")}</dd></div>
        </dl>
        <p role="status">{t(group.Ready && current ? "manage.labs.group.ready" : "manage.labs.group.notReady")}</p>
        <p>{t("manage.labs.group.prepareHelp")}</p>
        {(group.FailureCode || group.FailureMessage) && <p className="event-stands__error">{standReasonText(group.FailureMessage || group.FailureCode)}</p>}
        <AllocationFacts resources={group.Resources} current={current} />
    </section>;
}

function LabBlock({eventID, teamID, lab, canManage}: {eventID: string; teamID: string; lab: StandDetailLab; canManage: boolean}) {
    const t = useT()
    const live = lab.Live;
    const actionsAllowed = canManage && lab.Lab?.ClosedAt == null;
    const target = JSON.stringify([eventID, teamID, lab.ChallengeID, lab.Lab?.ID, lab.Lab?.AgentUID, lab.Lab?.Revision]);
    const queue = queueLineStaff(live?.Queue);
    const warnings = [live?.ImageWarning, live?.GroupImageWarning].filter(Boolean).join(", ");
    return <li className="event-stands__lab-block">
        <div className="event-stands__challenge-head"><strong>{lab.ChallengeName || lab.ChallengeID.slice(0, 8)}</strong><span className={`event-stands__status is-${labStatusTone[lab.Status]}`}>{labStatusLabel()[lab.Status]}</span></div>
        {/* The only question of a stand, named as the stand itself, says nothing twice. */}
        {lab.Questions && lab.Questions.some(question => question.Name !== lab.ChallengeName) && <ul aria-label={t("manage.labs.lifecycle.questions")}>{lab.Questions.map(question => <li key={question.EventChallengeID}>{question.Name}</li>)}</ul>}
        {lab.Reason && <small className="event-stands__error">{standReasonText(lab.Reason)}</small>}
        {lab.LiveUnavailable && <small className="event-participants-table__dim">{t("manage.labs.detail.liveUnavailable")}</small>}
        {queue && <small role="status">{queue}</small>}
        {warnings && <small className="event-participants-table__dim">{t("lab.live.imageWarning", {images: warnings})}</small>}
        {live && live.Devices.length > 0 && <ul className="event-stands__devices">{live.Devices.map(device => <DeviceRow key={device.Name} eventID={eventID} teamID={teamID} challengeID={lab.ChallengeID} device={device} canManage={actionsAllowed} target={target} />)}</ul>}
    </li>;
}

/** The stand of one team beside the table; `facts` is the line under its name, `actions` what can be done with it. */
export function StandDetails({eventID, teamID, canManage, facts, actions, onClose}: {eventID: string; teamID: string; canManage: boolean; facts?: ReactNode; actions?: ReactNode; onClose: () => void}) {
    const t = useT()
    const detail = useQuery<StandDetail>({
        queryKey: ["event-management-stand-detail", eventID, teamID], queryFn: () => getStandDetail(eventID, teamID),
        refetchInterval: 10_000, refetchOnWindowFocus: false, retry: (count, error) => !isOverloadOrRateLimit(error) && count < 1, placeholderData: keepPreviousData,
    });
    const data = detail.data?.TeamID === teamID ? detail.data : undefined;
    return <Details title={!data ? t("manage.labs.detail.titleShort") : data.Moderators ? t("manage.labs.moderatorsStand") : standTeamName(data)} meta={facts} actions={actions} onClose={onClose}>
        <div className="event-stands__detail">
            {detail.isError && !data ? <EventLoadError compact message={standErrorMessage(detail.error, t("manage.labs.detail.loadFailed"))} error={detail.error} onRetry={() => void detail.refetch()} />
                : !data ? <EventLoading compact />
                : data.Labs.length === 0 ? <EmptyState kind="stand" compact message={t("manage.labs.detail.empty")} />
                : <ul className="event-stands__challenges">{data.Labs.map(lab => <LabBlock key={lab.Lab?.ID ?? lab.ChallengeID} eventID={eventID} teamID={data.TeamID} lab={lab} canManage={canManage} />)}</ul>}
            {/* What the laboratory itself reports, for whoever looks for a fault: folded until asked for. */}
            {data && (data.Group || data.Labs.some(lab => lab.Lab)) && <PanelBlock id="stand-technical" icon={Wrench} title={t("manage.labs.detail.technical")} closed>
                {data.Group && <ManagedGroupFacts group={data.Group} stale={detail.isError} />}
                {data.Labs.map(lab => lab.Lab && <Fragment key={lab.Lab.ID}><h3>{lab.ChallengeName || lab.ChallengeID.slice(0, 8)}</h3><ManagedLabFacts lab={lab.Lab} stale={detail.isError} /></Fragment>)}
            </PanelBlock>}
        </div>
    </Details>;
}
