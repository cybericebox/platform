import { useT } from "@/i18n/useT"
import type {CSSProperties} from "react";
import {BookOpen, Check, Network} from "lucide-react";
import type {OwnChallenge} from "@/api/participantChallenges";
import {EventBrandLogo} from "@/components/event/EventBrandLogo";
import {EventTooltip} from "@/components/ui/EventTooltip";
import {awardedPoints, difficultyLabel, isDone, isTheory, isUnscored, lockedLabel} from "./challengeBoardModel";
import {pointsLabel} from "./hintModel";

export function ChallengeTile({challenge, showDifficulty = true, accepted = false, onOpen}: {
    challenge: OwnChallenge;
    showDifficulty?: boolean;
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
    const points = theory ? "" : unscored ? t("challenges.points.none") : solved ? `+${awardedPoints(challenge)}` : String(challenge.Points);
    const scoreStyle = {"--ib-tile-score-scale": Math.min(1, 4 / Math.max(points.length, 1))} as CSSProperties;
    const difficulty = showDifficulty && !theory && ["elementary", "trivial", "easy", "medium", "hard", "insane"].includes(challenge.Snapshot.difficulty)
        ? difficultyLabel(challenge.Snapshot.difficulty) : null;
    const label = challenge.Locked ? lockedLabel(challenge) : "";
    const classes = ["ib-tile", !difficulty && !theory && "ib-tile--title-only", challenge.Locked && "is-locked", solved && "is-solved", unavailable && "is-closed", loading && "is-loading"].filter(Boolean).join(" ");
    return <EventTooltip content={name} className="ib-tile-tip" floating silent>{() => <button type="button" className={classes} data-challenge-id={challenge.EventChallengeID} data-accepted={accepted || undefined} aria-disabled={challenge.Locked || undefined} aria-busy={loading || undefined}
        aria-label={[name, theory ? t("challenges.theory.label") : unscored ? points : pointsLabel(solved ? awardedPoints(challenge) : challenge.Points), challenge.Infrastructure && t("challenges.modal.lab"), difficulty, label, solved && t(theory ? "challenges.theory.done" : unscored ? "challenges.modal.completed" : "challenges.tile.state.solved"), challenge.Closed && t("challenges.tile.state.closed"), challenge.Withdrawn && t("challenges.tile.state.withdrawn")].filter(Boolean).join(", ")}
        onClick={challenge.Locked ? undefined : event => onOpen(challenge, event.currentTarget)}>
        <span className="ib-tile__main">
            <span className="ib-tile__name">{name}</span>
            {difficulty && <span className="ib-tile__difficulty">{difficulty}</span>}
            {theory && <span className="ib-tile__difficulty">{t("challenges.theory.label")}</span>}
        </span>
        <span className="ib-tile__score">
            {challenge.Infrastructure && <EventTooltip content={t("challenges.modal.lab")} className="ib-tile__lab-tip" floating silent>{() => <span className="ib-tile__lab" role="img" aria-label={t("challenges.modal.lab")}><Network aria-hidden="true" /></span>}</EventTooltip>}
            {theory ? <span className="ib-tile__pts" aria-hidden="true">{solved ? <Check className="ib-tile__book" /> : <BookOpen className="ib-tile__book" />}</span> : unscored ? <span className="ib-tile__pts ib-tile__pts--none">{solved ? t("challenges.modal.completed") : points}</span> : <span className="ib-tile__pts" style={scoreStyle}>{points}</span>}
        </span>
        {loading && <span className="ib-tile__loading" aria-hidden="true"><EventBrandLogo className="ib-tile__loading-logo" size={32} /></span>}
    </button>}</EventTooltip>;
}
