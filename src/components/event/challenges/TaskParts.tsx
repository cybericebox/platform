"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import {Copy, ExternalLink, Monitor, Shield} from "lucide-react";
import type {LabRuntime} from "@/api/manageLabs";
import type {OwnChallenge} from "@/api/participantChallenges";
import {t, tPlural} from "@/i18n/t";
import {ChallengeSolvesTab} from "./ChallengeSolvesTab";

// The screen of a virtual machine: protocol vnc, no port.
export const isScreen = (entry: LabRuntime["Access"][number]) => entry.Protocol === "vnc";

const accessTypeLabel = (protocol: string) => protocol === "vnc" ? t("challenges.machines.type.screen")
    : protocol === "terminal" ? t("challenges.machines.type.terminal")
        : protocol === "" || protocol === "http" || protocol === "https" ? t("challenges.machines.type.web") : "";

// The machines of the task as a list: the name, the address and the login with a copy button each. A web entry, a
// terminal and a screen open through the lab proxy (the button); without an address the row names the kind of access.
export function MachineList({access, onOpen, connectVpn}: {access: LabRuntime["Access"]; onOpen: (device: string, port: number, screen?: boolean) => void; connectVpn?: () => void}) {
    const t = useT()
    if (access.length === 0) return null;
    return <section className="event-machines" aria-label={t("challenges.machines")}>
        {connectVpn && <div className="event-machines__head"><button type="button" className="ib-btn ib-btn--sm ib-btn--ghost" onClick={connectVpn}><Shield aria-hidden="true" />{t("challenges.machines.connect")}</button></div>}
        <ul>{access.map(entry => {
            const screen = isScreen(entry);
            const address = entry.Address || (entry.URL || screen ? "" : `${entry.Device}:${entry.Port}`);
            const type = accessTypeLabel(entry.Protocol);
            return <li key={`${entry.Device}:${entry.Port}:${entry.Protocol}`} className="event-machine">
                <b className="event-machine__name">{entry.Device}</b>
                {address ? <CopyValue value={address} /> : <span className="event-machine__type">{type}</span>}
                {entry.Login ? <CopyValue value={entry.Login} plain /> : <span />}
                {screen ? entry.URL
                    ? <button type="button" className="ib-btn ib-btn--sm" onClick={() => onOpen(entry.Device, entry.Port, true)}><Monitor aria-hidden="true" />{t("challenges.machines.screen")}</button>
                    : <span className="event-machine__type" role="status">{t("challenges.machines.starting")}</span>
                    : entry.URL ? <button type="button" className="ib-btn ib-btn--sm" onClick={() => onOpen(entry.Device, entry.Port)}><ExternalLink aria-hidden="true" />{t("challenges.machines.open")}</button> : <span />}
            </li>;
        })}</ul>
    </section>;
}

function CopyValue({value, plain = false}: {value: string; plain?: boolean}) {
    const t = useT()
    const [done, setDone] = useState(false);
    return <span className="event-machine__value">
        <span className={plain ? undefined : "ib-num"}>{value}</span>
        <button type="button" className="ib-icon-btn ib-icon-btn--sm" aria-label={t("challenges.machines.copy", {value})} onClick={() => {
            void navigator.clipboard?.writeText(value).then(() => { setDone(true); window.setTimeout(() => setDone(false), 1500); }).catch(() => undefined);
        }} data-done={done || undefined}><Copy aria-hidden="true" /></button>
    </span>;
}

// «Розвʼязали: 11 команд» under the question's name; the list of who solved it opens on a click. Nobody yet: nothing.
export function TaskSolves({challenge, eventID, teamMode, moderators, isPreview}: {challenge: OwnChallenge; eventID: string; teamMode: boolean; moderators: boolean; isPreview: boolean}) {
    const t = useT()
    const [open, setOpen] = useState(false);
    const count = challenge.SolveCount;
    if (count === 0) return null;
    return <details className="event-task__solves" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
        <summary>{count !== null ? tPlural(teamMode ? "challenges.task.solvedBy" : "challenges.task.solvedByPeople", count) : t("challenges.modal.solvesTab")}</summary>
        {open && <ChallengeSolvesTab key={challenge.EventChallengeID} eventID={eventID} challengeID={challenge.EventChallengeID} moderators={moderators} previewTask={isPreview ? challenge : undefined} enabled />}
    </details>;
}
