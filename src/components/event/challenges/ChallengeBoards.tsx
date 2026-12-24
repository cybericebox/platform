"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import {Check, Lock} from "lucide-react";
import {EmptyState} from "@/components/ui/EmptyState";
import type {OwnChallenge} from "@/api/participantChallenges";
import {ChallengeTile} from "./ChallengeTile";
import {EventTooltip} from "@/components/ui/EventTooltip";

/** One module on the tiles board: its name, a short legend and the tiles of its tasks. */
export type TileSection = {
    key: string; name: string; legend: string; visible: OwnChallenge[];
    // Opens the intro of the module; null when it has none or is closed.
    onIntro: (() => void) | null;
    // What keeps a closed module closed, and whether its time is over.
    lock: string | null; over: boolean;
};

type BoardProps = {sections: TileSection[]; acceptedID: string | null; showDifficulty: boolean; onOpen: (challenge: OwnChallenge, tile: HTMLButtonElement) => void; toolbar?: React.ReactNode; emptyMessage: string; onResetFilters?: () => void};

export function TilesBoard({sections, acceptedID, showDifficulty, onOpen, toolbar, emptyMessage, onResetFilters}: BoardProps) {
    const t = useT()
    return <div className="ib-board event-board">
        <div className="ib-board__bar">{toolbar}</div>
        <div className="ib-board__body">
            {sections.map(item => <section key={item.key} className={`ib-board__sec${item.visible.length || item.lock !== null ? "" : " is-done"}`} aria-label={item.name}>
                <header className="ib-board__cat">
                    {!item.visible.length && item.lock === null && <Check size={14} aria-hidden="true" />}
                    <EventTooltip truncated placement="bottom" content={item.name}>{() => <h3>{item.name}</h3>}</EventTooltip>
                    {item.over && <span className="event-board__note">{t("challenges.big.finished")}</span>}
                </header>
                {item.lock !== null && <p className="event-board__lock"><Lock className="ib-icon" aria-hidden="true" />{item.lock || t("challenges.big.closed")}</p>}
                <Legend item={item} />
                {item.visible.length > 0 && <div className="ib-tiles">{item.visible.map(challenge => <ChallengeTile key={challenge.EventChallengeID} challenge={challenge} showDifficulty={showDifficulty} accepted={acceptedID === challenge.EventChallengeID} onOpen={onOpen} />)}</div>}
            </section>)}
            {!sections.length && <div className="ib-board__state"><EmptyState message={emptyMessage} picture={onResetFilters ? undefined : "cards"} />{onResetFilters && <button type="button" className="ib-btn ib-btn--sm" onClick={onResetFilters}>{t("challenges.filter.reset")}</button>}</div>}
        </div>
    </div>;
}

// The legend in two lines; a press shows it whole. The link leads to the intro of the module (files, stand).
function Legend({item}: {item: TileSection}) {
    const t = useT()
    const [open, setOpen] = useState(false);
    if (!item.legend && !item.onIntro) return null;
    return <div className="event-board__legend">
        {item.legend && <button type="button" className={`event-board__story${open ? " is-open" : ""}`} aria-expanded={open} onClick={() => setOpen(current => !current)}>{item.legend}</button>}
        {item.onIntro && <button type="button" className="event-board__intro" onClick={item.onIntro}>{t("challenges.intro.title")}</button>}
    </div>;
}
