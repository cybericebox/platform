import {getLocale} from "@/utils/language";
import type {AnalyticsInactive, AnalyticsMatrix, AnalyticsScores} from "@/api/manageAnalyticsTasks";
import {t} from "@/i18n/t";
import {holdPoints} from "@/components/event/charts/holdPoints";
import {chartSeries} from "@/components/event/charts/chartTheme";

// Pure helpers of the score chart, the matrix cells and the inactive teams. Chart colours and axes follow the results
// chart (scoreboard/ScoreChart).
const axisText = "var(--ib-chart-axis)";
const gridLine = "var(--ib-chart-grid)";
const axisLine = "var(--ib-chart-line)";
export const scorePalette = chartSeries;

export const TOP_OPTIONS = [5, 10, 20] as const;
export const DEFAULT_TOP = 10;
export const MAX_CHOSEN_TEAMS = 20;
export const INACTIVE_OPTIONS = [15, 30, 60, 120, 240] as const;
export const DEFAULT_INACTIVE_MINUTES = 30;

export const scoresHaveData = (scores: AnalyticsScores) => scores.Series.some(series => series.Points.length > 1 || (series.Points[0]?.Score ?? 0) > 0);

// Every team's running score as a smooth monotone line (a score changes at a solve or a
// hint), in the ranking order, with the wheel / slider zoom.
export function scoreChartOption(scores: AnalyticsScores) {
    const from = Date.parse(scores.Period.From);
    const to = Date.parse(scores.Period.To);
    return {
        color: scorePalette,
        grid: {left: 44, right: 16, top: 36, bottom: 64},
        legend: {type: "scroll", top: 0, textStyle: {color: "var(--ib-chart-legend)"}},
        tooltip: {trigger: "axis"},
        xAxis: {type: "time", min: from, max: Math.max(to, from + 1), axisLine: {lineStyle: {color: axisLine}}, axisLabel: {color: axisText}, splitLine: {show: false}},
        yAxis: {type: "value", axisLabel: {color: axisText}, splitLine: {lineStyle: {color: gridLine}}},
        dataZoom: [{type: "inside", filterMode: "none"}, {type: "slider", height: 18, bottom: 8, filterMode: "none"}],
        series: scores.Series.map(series => ({
            name: series.Name, type: "line", smooth: true, smoothMonotone: "x", showSymbol: false, lineStyle: {width: 2}, emphasis: {focus: "series"},
            data: holdPoints(series.Points.map((point): [number, number] => [Date.parse(point.At), point.Score])),
        })),
    };
}

// Teams the chart can still add: not drawn yet, best first.
export function pickableTeams(scores: AnalyticsScores | undefined, chosen: string[]): {value: string; label: string}[] {
    return (scores?.Teams ?? []).filter(team => !team.Selected && !chosen.includes(team.TeamID)).map(team => ({value: team.TeamID, label: team.Name}));
}

export type MatrixCellKind = "solved" | "tried" | "untouched";
export type MatrixCell = {kind: MatrixCellKind; attempts: number; solvedAt: string | null};

const untouched: MatrixCell = {kind: "untouched", attempts: 0, solvedAt: null};

// team × task -> cell; the API lists only the touched ones.
export function matrixIndex(matrix: AnalyticsMatrix): (teamID: string, challengeID: string) => MatrixCell {
    const cells = new Map<string, MatrixCell>();
    for (const cell of matrix.Cells) {
        cells.set(`${cell.TeamID}:${cell.ChallengeID}`, cell.SolvedAt ? {kind: "solved", attempts: cell.Attempts, solvedAt: cell.SolvedAt} : {kind: "tried", attempts: cell.Attempts, solvedAt: null});
    }
    return (teamID, challengeID) => cells.get(`${teamID}:${challengeID}`) ?? untouched;
}

export function filterMatrixTeams(teams: AnalyticsMatrix["Teams"], search: string): AnalyticsMatrix["Teams"] {
    const needle = search.trim().toLocaleLowerCase(getLocale());
    return needle ? teams.filter(team => team.Name.toLocaleLowerCase(getLocale()).includes(needle)) : teams;
}

// Ascending: who solved it first, then who only tried (fewer attempts first); untouched always last.
const TRIED_AFTER_SOLVED = 1e15;
export function matrixSortValue(team: AnalyticsMatrix["Teams"][number], key: string, cell: (teamID: string, challengeID: string) => MatrixCell): string | number | null {
    if (key === "team") return team.Name;
    if (key === "points") return team.Points;
    if (!key.startsWith("task.")) return null;
    const item = cell(team.TeamID, key.slice("task.".length));
    return item.kind === "untouched" ? null : item.solvedAt ? Date.parse(item.solvedAt) : TRIED_AFTER_SOLVED + item.attempts;
}

export const matrixHasData = (matrix: AnalyticsMatrix) => matrix.Tasks.length > 0 && matrix.Teams.length > 0;

export const inactiveMinutesLabel = (minutes: number) =>
    minutes >= 60 && minutes % 60 === 0 ? t("manage.analytics.progress.inactive.hours", {hours: minutes / 60}) : t("manage.analytics.progress.inactive.minutes", {minutes});

export const inactiveHasTeams = (inactive: AnalyticsInactive) => inactive.Teams.length > 0;
