import type {CorrectionPreview, CorrectionTeam} from "@/api/manageCorrections";
import {t, tPlural} from "@/i18n/t";

// The figures of the preview that are not zero, one short line each.
export function previewFacts(preview: CorrectionPreview): string[] {
    const lines: Array<[number, string]> = [
        [preview.AttemptsJudged, "manage.corrections.fact.judged"], [preview.TeamsNewlySolved, "manage.corrections.fact.newlySolved"], [preview.TeamsSolvedEarlier, "manage.corrections.fact.solvedEarlier"],
        [preview.TeamsUnsolved, "manage.corrections.fact.unsolved"], [preview.HintsRefunded, "manage.corrections.fact.hints"], [preview.TeamsInformed, "manage.corrections.fact.informed"],
    ];
    return lines.filter(([count]) => count > 0).map(([count, key]) => tPlural(key, count));
}

const place = (value: number | null) => value === null ? t("manage.corrections.noPlace") : String(value);

// Only the teams that change: place, points and whether the question counts for them.
export function CorrectionTable({teams}: {teams: CorrectionTeam[]}) {
    return <div className="event-correction__table" role="region" tabIndex={0} aria-label={t("manage.corrections.tableLabel")}>
        <table>
            <thead><tr>
                <th scope="col">{t("manage.corrections.col.team")}</th>
                <th scope="col" className="ib-num">{t("manage.corrections.col.place")}</th>
                <th scope="col" className="ib-num">{t("manage.corrections.col.points")}</th>
                <th scope="col">{t("manage.corrections.col.solved")}</th>
            </tr></thead>
            <tbody>{teams.map(team => <tr key={team.TeamID}>
                <td>{team.TeamName}</td>
                <td className="ib-num">{place(team.PlaceBefore)} → {place(team.PlaceAfter)}</td>
                <td className="ib-num">{team.PointsBefore} → {team.PointsAfter}</td>
                <td>{team.SolvedBefore === team.SolvedAfter ? "" : team.SolvedAfter ? t("manage.corrections.solvedNow") : t("manage.corrections.unsolvedNow")}</td>
            </tr>)}</tbody>
        </table>
    </div>;
}
