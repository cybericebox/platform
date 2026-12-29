"use client";

import { useT } from "@/i18n/useT"
import type {ReactNode} from "react";
import Link from "next/link";
import {DialogModal} from "../DialogModal";
import {joinResultIcons} from "./joinResultIcons";
import type {JoinOutcome} from "./joinPreviewModel";

// Registration stays over the event landing. A pending or rejected application
// can only close the dialog; team navigation requires an approved application.
export function JoinDialog({outcome, teamMode, started = false, onClose, tools, title, resultTitle, resultText, approvedWay, children}: {approvedWay?: {href: string; label: string} | null; started?: boolean; outcome?: JoinOutcome; teamMode: boolean; onClose: () => void; children?: ReactNode; tools?: ReactNode; title?:string; resultTitle?:string; resultText?:string}) {
    const t = useT()
    const Icon = outcome ? joinResultIcons[outcome] : null;
    return <DialogModal open onClose={onClose} title={outcome ? resultTitle ?? t(`joinPreview.result.${outcome}.title`) : title ?? t("join.title")} size={outcome ? "sm" : "md"} headerActions={tools}
        footer={outcome ? outcome === "approved" && approvedWay !== null
            // Alone and already started: there is nothing to prepare, the tasks are the way on. The caller may name
            // another way, or say there is none.
            ? <Link className="ib-btn ib-btn--primary" href={approvedWay?.href ?? (teamMode ? "/team" : started ? "/challenges" : "/profile")}>{approvedWay?.label ?? t(teamMode ? "join.openTeam" : started ? "nav.toChallenges" : "nav.participation")}</Link>
            : <button className="ib-btn ib-btn--primary" type="button" onClick={onClose}>{t("join.acknowledge")}</button> : undefined}>
        {outcome && Icon ? <div className={`event-join-dialog__status event-join-result--${outcome}`} role="status"><Icon size={24} aria-hidden="true" /><p>{resultText ?? t(outcome === "approved" ? teamMode ? "join.result.approved.team" : started ? "join.result.approved.started" : "join.result.approved.individual" : `joinPreview.result.${outcome}.text`)}</p></div> : children}
    </DialogModal>;
}
