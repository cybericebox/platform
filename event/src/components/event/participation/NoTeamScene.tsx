"use client";

import type {ReactNode} from "react";
import {useT} from "@/i18n/useT";
import {EmptyPicture} from "@ui/state-pictures/StatePicture";
import "@/components/event/challenges/stateScene.css";

// A person without a team, alone in its block: people and the empty place among them, what it is, and one line.
export function NoTeamScene({title, note, facts, children}: {title?: string; note: string; facts?: string; children?: ReactNode}) {
    const t = useT()
    const heading = title ?? t("participation.noTeam.title");
    return <section className="event-scene ib-page-waves" aria-label={heading}>
        <EmptyPicture kind="list" />
        <h2>{heading}</h2>
        <p className="event-scene__note">{note}</p>
        {facts && <p className="event-scene__note">{facts}</p>}
        {children}
    </section>;
}
