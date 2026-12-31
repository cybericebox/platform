"use client";

import {useEffect, useMemo, useState} from "react";
import ReactECharts from "echarts-for-react";
import type {ManageResultsSnapshot} from "@/api/manageResults";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {useT} from "@/i18n/useT";
import {clockLabel} from "@/utils/resultsFreeze";
import {getLocale} from "@/utils/language";
import {useChartTokens} from "../charts/chartTokens";
import {teamColors} from "../charts/teamColors";
import {chartLines, chartStop, curveAt} from "../live/liveChart";
import "./standardResults.css";

// A phone names fewer lines than it draws: more would push the table off the first screen.
const phoneLegend = 5;

// «2 000» in Ukrainian, «2,000» in English: four digits are grouped too.
const amount = (value: number) => new Intl.NumberFormat(getLocale(), {useGrouping: "always"}).format(value);

// Midnight is named by its day: an event of several days has a mark for each, and all of them would read «00:00».
export function axisTime(value: number): string {
    const at = new Date(value);
    return at.getHours() === 0 && at.getMinutes() === 0
        ? new Intl.DateTimeFormat(getLocale(), {day: "2-digit", month: "2-digit"}).format(at) : clockLabel(at);
}

function useNow(every: number) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {const timer = setInterval(() => setNow(Date.now()), every); return () => clearInterval(timer);}, [every]);
    return now;
}

function Chart({event, results, lines, theme}: {event: PublicEventInfo; results: ManageResultsSnapshot; lines: number; theme: "light" | "dark"}) {
    const t = useT();
    const now = useNow(30_000);
    const colors = useMemo(() => teamColors(results, theme === "dark" ? "#211A52" : "#FFFFFF"), [results, theme]);
    const series = useMemo(() => {
        const start = Date.parse(event.StartTime);
        const end = Math.max(start + 60_000, Math.min(event.FinishTime ? Date.parse(event.FinishTime) : now, now));
        const frozen = results.Freeze.Applied && results.Freeze.FrozenAt ? Date.parse(results.Freeze.FrozenAt) : null;
        const stop = chartStop(start, end, frozen);
        return {start, stop, lines: chartLines(results, lines, start).map(line => ({
            id: line.teamID, name: line.name, color: colors.get(line.teamID),
            data: [...line.curve.times.flatMap((time, index) => time < stop ? [[time, line.curve.values[index]]] : []), [stop, curveAt(line.curve, stop)]],
        }))};
    }, [event.StartTime, event.FinishTime, results, lines, colors, now]);
    const option = useMemo(() => ({
        animation: false,
        grid: {left: 4, right: 24, top: 10, bottom: 0, containLabel: true},
        tooltip: {trigger: "axis", confine: true, order: "valueDesc", valueFormatter: (value: unknown) => amount(Number(value))},
        xAxis: {type: "time", min: series.start, max: series.stop, axisLabel: {hideOverlap: true, showMaxLabel: false, formatter: axisTime}, axisPointer: {label: {show: false}}, splitLine: {show: false}},
        yAxis: {type: "value", minInterval: 1, splitNumber: 4, axisLabel: {formatter: amount}},
        series: series.lines.map(line => ({type: "line", name: line.name, smooth: true, smoothMonotone: "x", showSymbol: false, color: line.color, lineStyle: {width: 2}, data: line.data})),
    }), [series]);
    const resolved = useChartTokens(option);
    return <section className="event-standings__chart">
        <ul className="event-standings__legend">
            {series.lines.map((line, index) => <li key={line.id} className={index >= phoneLegend ? "is-extra" : undefined} title={line.name}>
                <i style={{background: line.color}} aria-hidden="true" /><span>{line.name}</span>
            </li>)}
        </ul>
        <div className="event-standings__plot" role="img" aria-label={t(event.Participation === 1 ? "live.chart.teamsAria" : "live.chart.participantsAria")}>
            <ReactECharts style={{height: "100%", width: "100%"}} option={resolved} notMerge />
        </div>
    </section>;
}

// The standard results screen as a page of the site: the chart of the first places and the whole table under it. No
// team is marked as the reader's own.
export function StandardResults({event, results, lines, theme}: {event: PublicEventInfo; results: ManageResultsSnapshot; lines: number; theme: "light" | "dark"}) {
    const t = useT();
    const teams = event.Participation === 1;
    return <div className="event-standings">
        {lines > 0 && <Chart event={event} results={results} lines={lines} theme={theme} />}
        <div className="ib-table-wrap event-standings__table">
            <table className="ib-table" aria-label={t("nav.results")}>
                <thead><tr>
                    <th scope="col" className="ib-table__num event-standings__place">{t("results.standard.place")}</th>
                    <th scope="col">{t(teams ? "live.table.team" : "live.table.participant")}</th>
                    <th scope="col" className="ib-table__num event-standings__solved">{t("results.standard.solved")}</th>
                    <th scope="col" className="ib-table__num event-standings__points">{t("live.table.points")}</th>
                </tr></thead>
                <tbody>{results.Scoreboard.map(team => <tr key={team.TeamID}>
                    <td className="ib-table__num">{team.Rank}</td>
                    <td className="ib-table__name ib-table__trunc" title={team.TeamName}>{team.TeamName}</td>
                    <td className="ib-table__num">{team.Solved}</td>
                    <td className="ib-table__num">{amount(team.Points)}</td>
                </tr>)}</tbody>
            </table>
        </div>
    </div>;
}
