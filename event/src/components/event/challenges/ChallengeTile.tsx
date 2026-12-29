import { useT } from "@/i18n/useT"
import {useLayoutEffect, useRef, useState} from "react";
import {BookOpen, Check, Lock, User, Users, X} from "lucide-react";
import type {OwnChallenge} from "@/api/participantChallenges";
import {EventBrandLogo} from "@/components/event/EventBrandLogo";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {awardedPoints, difficultyLabel, isDone, isTheory, isUnscored, lockedLabel} from "./challengeBoardModel";
import {pointsLabel} from "./hintModel";

// A task on the board: its name and state mark, under them the points and how many solved it. A task without points shows no number.
export function ChallengeTile({challenge, team = false, difficulty = false, accepted = false, onOpen}: {
    challenge: OwnChallenge;
    // The count of solvers is of teams, not of people.
    team?: boolean;
    // The event shows how hard a task is.
    difficulty?: boolean;
    accepted?: boolean;
    onOpen: (challenge: OwnChallenge, tile: HTMLButtonElement) => void;
}) {
    const t = useT()
    const name = challenge.Snapshot.name;
    const theory = isTheory(challenge);
    const unscored = isUnscored(challenge);
    const solved = isDone(challenge);
    const loading = !!challenge.LockedBusy;
    const unavailable = !solved && (challenge.Closed || challenge.Withdrawn || (challenge.Locked && !loading));
    const points = theory || unscored || challenge.NoPoints ? "" : String(solved ? awardedPoints(challenge) : challenge.Points);
    // No attempt left, or the last answer was refused: the mark in the corner and the colour of the tile say so.
    const out = !solved && challenge.AttemptsLeft === 0;
    const wrong = !solved && !out && challenge.LastAnswer?.Correct === false;
    const count = theory ? null : challenge.SolveCount ?? null;
    const level = difficulty && !theory ? difficultyLabel(challenge.Snapshot.difficulty) : "";
    const state = out ? t("challenges.modal.attemptsExhausted") : wrong ? t("challenges.task.answerWrong") : "";
    const label = challenge.Locked ? lockedLabel(challenge) : "";
    // Why a faded tile cannot be opened or answered: said by the lock and its tooltip.
    const why = !unavailable ? "" : challenge.Withdrawn ? t("challenges.tile.state.withdrawn") : challenge.Closed ? t("challenges.tile.state.closed") : label;
    // The bubble repeats the name only where the tile cuts it (or has something more to say).
    const nameRef = useRef<HTMLSpanElement>(null);
    const [cut, setCut] = useState(true);
    useLayoutEffect(() => {
        const node = nameRef.current;
        if (node) setCut(node.clientHeight === 0 || node.scrollHeight > node.clientHeight + 1);
    }, [name]);
    const classes = ["ib-tile", challenge.Locked && "is-locked", solved && "is-solved", out && "is-out", wrong && "is-wrong", unavailable && "is-closed", loading && "is-loading"].filter(Boolean).join(" ");
    const tile = <button type="button" className={classes} data-challenge-id={challenge.EventChallengeID} data-accepted={accepted || undefined} aria-disabled={challenge.Locked || undefined} aria-busy={loading || undefined}
        aria-label={[name, theory ? t("challenges.theory.label") : challenge.NoPoints ? "" : unscored ? t("challenges.points.none") : pointsLabel(solved ? awardedPoints(challenge) : challenge.Points), challenge.Infrastructure && t("challenges.modal.lab"), label, solved && t(theory ? "challenges.theory.done" : unscored ? "challenges.modal.completed" : "challenges.tile.state.solved"), state, level, count !== null && t("challenges.task.solved", {count}), challenge.Closed && t("challenges.tile.state.closed"), challenge.Withdrawn && t("challenges.tile.state.withdrawn")].filter(Boolean).join(", ")}
        onClick={challenge.Locked ? undefined : event => onOpen(challenge, event.currentTarget)}>
        <span className="ib-tile__head">
            <span className="ib-tile__name" ref={nameRef}>{name}</span>
            {solved ? <Check className="ib-tile__mark is-ok" aria-hidden="true" /> : out ? <X className="ib-tile__mark is-out" aria-hidden="true" /> : null}
        </span>
        <span className="ib-tile__foot">
            {points && <span className="ib-tile__pts">{points}</span>}
            <span className="ib-tile__by">{unavailable ? <><Lock aria-hidden="true" /><span>{why}</span></> : theory ? <><BookOpen aria-hidden="true" /><span>{t("challenges.theory.label")}</span></> : null}</span>
            {level && !unavailable && <span className="ib-tile__level">{level}</span>}
            {count !== null && <span className="ib-tile__solvers">{team ? <Users aria-hidden="true" /> : <User aria-hidden="true" />}{count}</span>}
        </span>
        {loading && <span className="ib-tile__loading" aria-hidden="true"><EventBrandLogo className="ib-tile__loading-logo" size={32} /></span>}
    </button>;
    return cut || why ? <EventTooltip content={why ? `${name}. ${why}` : name} className="ib-tile-tip" silent>{() => tile}</EventTooltip> : <span className="ib-tile-tip">{tile}</span>;
}
