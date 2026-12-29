"use client";

import type {ReactNode} from "react";
import {useT} from "@/i18n/useT";
import {EmptyPicture} from "@ui/state-pictures/StatePicture";
import "@/components/event/challenges/stateScene.css";

// A person without a team, alone in its block: people and the empty place among them, what it is, and one line.
export function NoTeamScene({note, children}: {note: string; children?: ReactNode}) {
    const t = useT()
    return <section className="event-scene" aria-label={t("participation.noTeam.title")}>
        <EmptyPicture kind="list" />
        <h2>{t("participation.noTeam.title")}</h2>
        <p className="event-scene__note">{note}</p>
        {children}
    </section>;
}
