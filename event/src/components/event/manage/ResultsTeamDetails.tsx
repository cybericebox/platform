"use client";

import {ListChecks} from "lucide-react";
import {Details} from "@ui/page/Details";
import type {ModeratorResultsTeam} from "@/api/manageResults";
import {FirstSolveBadge} from "@/components/event/challenges/FirstSolveBadge";
import {EmptyState} from "@/components/ui/EmptyState";
import {useT} from "@/i18n/useT";
import {getLocale} from "@/utils/language";
import {journalTime} from "./journalShared";
import {PanelBlock} from "./people/PanelBlock";
import {teamLabel} from "./resultsTable";
import "./journal.css";
import "./people/panel.css";

/** One row of the results beside the table: where the team stands and what it has solved. */
export function ResultsTeamDetails({team, onClose}: {team: ModeratorResultsTeam; onClose: () => void}) {
    const t = useT();
    const number = new Intl.NumberFormat(getLocale());
    const facts: [string, string][] = [
        [t("manage.results.column.rank"), team.Rank === null ? "—" : number.format(team.Rank)],
        [t("manage.results.column.points"), number.format(team.Points)],
        ...(team.Hints > 0 ? [[t("manage.results.column.hints"), team.HintPoints === 0 ? number.format(team.Hints) : t("manage.results.hintsValue", {count: team.Hints, points: number.format(team.HintPoints)})] as [string, string]] : []),
    ];
    const real = team.Individual && (team.RealName !== team.Name || team.Pseudonym) ? team.RealName : undefined;
    return <Details title={teamLabel(team)} meta={real} onClose={onClose}>
        <dl className="event-attempt__facts">{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
        <PanelBlock id="results-solves" icon={ListChecks} title={t("manage.results.detail.solves")} sum={number.format(team.Solves.length)}>
            {team.Solves.length === 0 ? <EmptyState kind="task" compact message={t("manage.results.detail.empty")} />
                : <ul className="event-results-solves">{team.Solves.map(solve => <li key={solve.ChallengeID}>
                    <b>{solve.ChallengeName || t("manage.attempts.challenge")}</b>
                    <span className="ib-num">{number.format(solve.Points)}</span>
                    <time dateTime={solve.SolvedAt}>{journalTime().format(new Date(solve.SolvedAt))}</time>
                    {solve.FirstBlood && <FirstSolveBadge />}
                </li>)}</ul>}
        </PanelBlock>
    </Details>;
}
