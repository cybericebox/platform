"use client";

import type {ReactNode} from "react";
import {useT} from "@/i18n/useT";
import {EmptyPicture} from "@ui/state-pictures/StatePicture";
import {PageOutline} from "@ui/page-outline/PageOutline";
import "@/components/event/challenges/stateScene.css";

// A person without a team, alone in its block: people and the empty place among them, what it is, and one line.
// `form`: a form stands under the words; "long" (the team has questions of its own) leaves no room for the outline.
export function NoTeamScene({title, note, facts, form, children}: {title?: string; note: string; facts?: string; form?: "short" | "long"; children?: ReactNode}) {
    const t = useT()
    const heading = title ?? t("participation.noTeam.title");
    return <section className="event-scene" aria-label={heading}>
        <EmptyPicture kind="list" />
        <h2>{heading}</h2>
        <p className="event-scene__note">{note}</p>
        {facts && <p className="event-scene__note">{facts}</p>}
        {children}
        {form !== "long" && <PageOutline kind="laptop" form={form === "short"} />}
    </section>;
}
