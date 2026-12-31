"use client";

import {SelectMenu} from "@ui/controls/select-menu";
import { useLang, useT } from "@/i18n/useT"
import {partLabel} from "@/utils/partLabel";
import {Fragment, createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type PointerEvent} from "react";
import {ChevronLeft, ChevronRight, Coins, Flag, Snowflake, Trophy, WifiOff} from "lucide-react";
import {EmptyState} from "@/components/ui/EmptyState";
import {EventLoading} from "@/components/event/EventLoading";
import type {LiveLayout, LiveWidget} from "@/api/manageLive";
import type {ManageResultsSnapshot} from "@/api/manageResults";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {liveCorners, liveLogoURL, liveWidgetLabels, type LiveCorner} from "./liveLayout";
import {liveCaptionShown, liveCaptionText, liveTextFloors, liveTextProfile, liveTextSize, liveStackHeight, liveStackUnits, liveTextSizes, liveTextVars, liveWidgetTextScale, type LiveTextProfile} from "./liveText";
import {liveAnnouncementFit, liveCaptionBlock, liveHeaderRow, liveRowLeading, liveTableFit, liveTimerFit, liveTitleFit} from "./liveFit";
import {liveStageSubtitle, liveTimerDigitMode, liveTimerDigits, liveTimerState, liveTimerUrgency, liveTimerZero, type LiveStage} from "./liveStages";
import {liveFlagsMode, liveFlagsSquare, liveInitials, liveMaxPoints, livePinTop, livePoints, liveTablePage, liveTablePageAt} from "./liveTable";
import {chartCutX, chartLines, chartMax, chartStop, curvePath, spreadLabels, liveTimeSteps} from "./liveChart";
import {useChartMotion, useCountTo, useRowMotion} from "./useLiveMotion";
import type {ChartTarget} from "./liveMotion";
import {teamChartSlots, teamColors} from "@/components/event/charts/teamColors";
import {liveSampleBigTasks, liveSampleSpan, liveSampleTaskDone} from "./liveSample";
import {liveRatingEvent, liveRatingRows, liveRatingText, liveSampleRating, type LiveRating} from "./liveRating";
import {LiveQR} from "./LiveQR";
import {TimeLabel} from "../TimeLabel";
import {LiveList, measureName, useElementSize, type LiveMetrics} from "./LiveParts";
import {liveAlign, LiveClock, LiveFactsBlock, LivePodium, LiveStagesBlock} from "./LiveBlocks";
import {whiteTextContrast} from "@/components/event/manage/deriveTheme";
import {liveBrandStyle, liveBranded} from "./liveBrand";
import {liveBlockColors, liveFillColor, liveHex, liveHighlightOf, liveMarkerOf, livePlaceImages, type LiveHighlight, type LiveMarker} from "./liveColors";
import {LivePlaceMark} from "./LiveMarks";
import {resolveEventLogoURL} from "@/utils/eventLogoURL";
import {clockLabel} from "@/utils/resultsFreeze";
import crest from "@/styles/assets/crest.webp";
import "./live.css";
import {t, tRich} from "@/i18n/t";

const noStages: LiveStage[] = [];

// The chart shows up to 15 lines in the team colours (teamColors): a team keeps its colour while it stays in the top
// 15, and the palette is picked for the background the lines are drawn on (owner, 2026-10-25).
export const liveChartMaxLines = teamChartSlots;

// The background under the chart lines: the block's own fill, else the screen (the event brand on the dark theme).
export function liveChartBackground(widget: LiveWidget | undefined, event: PublicEventInfo, theme: LiveLayout["theme"]): string {
    const fill = widget ? liveFillColor(widget, event.Theme, theme) : null;
    return fill ?? (theme === "light" ? "#F7F7F9" : liveHex(event.Theme.Brand) ?? "#211A52");
}

function frozenSuffix(results?: ManageResultsSnapshot): string {
    return results?.Freeze.Applied && results.Freeze.FrozenAt ? t("live.frozenSuffix", {time: clockLabel(results.Freeze.FrozenAt)}) : "";
}

// The moment the shown results are frozen at, null for live results.
function frozenAt(results?: ManageResultsSnapshot): string | null {
    return results?.Freeze.Applied && results.Freeze.FrozenAt ? results.Freeze.FrozenAt : null;
}

// A note under the timer, or in the title when the screen has no timer:
// “No connection · data as of 12:03” while the data is not live, else
// “Frozen at 10:59” while the results are frozen.
export type LiveNote = {kind: "offline" | "freeze"; text: string};

function liveNote(results: ManageResultsSnapshot | undefined, offlineSince: number | null): LiveNote | null {
    if (offlineSince !== null) return {kind: "offline", text: t("live.offline", {time: clockLabel(offlineSince)})};
    const frozen = frozenAt(results);
    return frozen ? {kind: "freeze", text: t("live.freeze.badge", {time: clockLabel(frozen)})} : null;
}

function NoteBadge({note, size}: {note: LiveNote; size?: number}) {
    const Icon = note.kind === "offline" ? WifiOff : Snowflake;
    return <span className={`live-freeze${note.kind === "offline" ? " live-freeze--offline" : ""}`} role={note.kind === "offline" ? "status" : undefined} style={size ? {fontSize: size} : undefined}>
        <Icon aria-hidden="true" />{note.text}
    </span>;
}

// The caption of a block: its own text or the default, null when hidden.
function captionOf(widget: LiveWidget, fallback: string): string | null {
    return liveCaptionShown(widget) ? liveCaptionText(widget, fallback) : null;
}

// What the chart shows at rest; it keeps its identity until the data changes.
function useChartTarget(results: ManageResultsSnapshot | undefined, count: number, start: number, palette: Map<string, string>): ChartTarget {
    return useMemo(() => {
        const lines = chartLines(results, count, start);
        return {lines: lines.map(item => ({...item, color: palette.get(item.teamID) ?? "currentColor"})), max: chartMax(lines)};
    }, [results, count, start, palette]);
}

function LiveChart({widget, event, results, now, theme, sample, metrics, suffix}: {widget: LiveWidget; event: PublicEventInfo; results?: ManageResultsSnapshot; now: number; theme: LiveLayout["theme"]; sample: boolean; metrics: LiveMetrics; suffix: string}) {
    const t = useT()
    const [ref, size] = useElementSize<HTMLDivElement>();
    const [labelRef, labelSize] = useElementSize<HTMLSpanElement>();
    const count = Math.min(liveChartMaxLines, Math.max(1, Number(widget.props.lines) || 5));
    // Sample results cover their own three hours, anchored by local editor data.
    const sampleEnd = sample && results && "SampleEnd" in results && typeof results.SampleEnd === "number" ? results.SampleEnd : 0;
    const start = sample ? sampleEnd - liveSampleSpan : Date.parse(event.StartTime);
    const end = sample ? sampleEnd : Math.max(start + 60000, Math.min(event.FinishTime ? Date.parse(event.FinishTime) : Number.POSITIVE_INFINITY, now || start + 60000));
    const frozen = frozenAt(results);
    // One caption line is the unit of the chart margins; the line names are body text.
    const line = labelSize.height || 18;
    const nameLine = line * metrics.body / Math.max(1, metrics.caption);
    // “Line labels → No labels”: the plot takes the whole width; the table can carry the colours.
    const named = widget.props.labels !== "none";
    // The column of the names is as wide as the longest of them (with its mark), up to a third of the block.
    const longest = Math.max(0, ...(results?.Scoreboard ?? []).slice(0, count).map(team => measureName(team.TeamName, metrics.body)));
    // A narrow block (a phone) with names wider than that keeps the plot wide and lists them in full under it.
    const wanted = longest * 1.08 + metrics.body * 1.3 + line * 0.5;
    const below = named && size.width > 0 && size.width < 560 && wanted > size.width * 0.32;
    const axis = line * 2.6, labels = named && !below ? Math.min(size.width * 0.32, wanted) : line * 0.4;
    const box = {left: axis, top: line * 0.6, width: Math.max(10, size.width - axis - labels - line * 0.6), height: Math.max(10, size.height - line * 2.2)};
    // A narrow plot (a phone) keeps three time labels: five would run into each other.
    // The width of a label is measured from a hidden one of the same font (the real glyphs, not an estimate); each needs
    // about one more label of air beside it. A plot narrower than two labels shows only the last one.
    const labelWidth = labelSize.width || measureName("00:00", metrics.caption);
    const labelsFit = Math.floor(box.width / (labelWidth * 1.9));
    const timeSteps = liveTimeSteps(labelsFit, box.width >= labelWidth * 2.4, end - start);
    const stop = chartStop(start, end, frozen ? Date.parse(frozen) : null);
    const background = liveChartBackground(widget, event, theme);
    const palette = useMemo(() => teamColors(results, background), [results, background]);
    // The lines move to new scores, a new axis maximum and new teams over about 0.6 s; the running clock only cuts them.
    const shown = useChartMotion(useChartTarget(results, count, start, palette));
    const series = shown.lines.map(item => ({...item, ...curvePath(item.curve, box, start, end, stop, shown.max)}));
    const cutX = chartCutX(box, start, end, stop);
    const labelYs = spreadLabels(series.map(item => item.endY), nameLine * 1.15, box.top, box.top + box.height);
    // Thick lines read from 15–20 m; a halo in the background colour keeps crossing lines apart. The leader is drawn last, on top.
    const stroke = Math.max(4, line * 0.24);
    const hasData = !!results?.Scoreboard.length;
    const caption = captionOf(widget, t("live.chart.title", {suffix}));
    return <div className="live-chart" data-live={theme}>
        {caption !== null && <h2>{caption}</h2>}
        <div className="live-chart__plot" ref={ref}>
            <span className="live-chart__probe live-chart__time" ref={labelRef} aria-hidden="true">00:00</span>
            {!hasData ? <EmptyState kind={event.Participation === 1 ? "team" : "person"} compact message={t(event.Participation === 1 ? "live.chart.empty" : "live.chart.emptyParticipants")} /> : size.width > 0 && <>
                <svg width={size.width} height={size.height} role="img" aria-label={event.Participation === 1 ? t("live.chart.teamsAria") : t("live.chart.participantsAria")}>
                    {[0, 0.25, 0.5, 0.75, 1].map(step => <line key={step} className="live-chart__grid" x1={box.left} x2={box.left + box.width} y1={box.top + box.height * (1 - step)} y2={box.top + box.height * (1 - step)} />)}
                    {cutX !== null && <line className="live-chart__freeze" x1={cutX} x2={cutX} y1={box.top} y2={box.top + box.height} />}
                    {[...series].reverse().map(item => <g key={item.teamID} opacity={item.opacity < 1 ? item.opacity : undefined}>
                        <path d={item.path} fill="none" stroke={background} strokeWidth={stroke + Math.max(3, line * 0.14)} strokeLinecap="round" strokeLinejoin="round" />
                        <path d={item.path} fill="none" stroke={item.color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" />
                    </g>)}
                </svg>
                {/* Near the right edge the word ends at the line instead of centring on it, so it is not cut. */}
                {cutX !== null && <span className="live-chart__freeze-label" style={{left: cutX, top: box.top, ...(cutX > box.left + box.width * 0.75 ? {transform: "translate(-100%,-110%)"} : {})}}><Snowflake aria-hidden="true" />{t("live.chart.frozen")}</span>}
                {[0, 0.5, 1].map(step => <span key={step} className="live-chart__axis" style={{top: box.top + box.height * (1 - step) - line / 2, width: axis - line * 0.5}}>{livePoints(shown.max * step)}</span>)}
                {timeSteps.map(step => <span key={step} className="live-chart__time" style={{left: box.left + box.width * step, top: box.top + box.height + line * 0.3, transform: `translateX(-${step * 100}%)`}}>{clockLabel(start + (end - start) * step)}</span>)}
                {named && !below && series.map((item, index) => <span key={item.teamID} className="live-chart__label" style={{top: labelYs[index] - nameLine / 2, left: box.left + box.width + line * 0.5, maxWidth: labels - line * 0.5, opacity: item.opacity < 1 ? item.opacity : undefined}}><i style={{background: item.color}} aria-hidden="true" /><span>{item.name}</span></span>)}
            </>}
        </div>
        {hasData && below && <ul className="live-chart__legend">{series.map(item => <li key={item.teamID}><i style={{background: item.color}} aria-hidden="true" /><span>{item.name}</span></li>)}</ul>}
    </div>;
}

// opaque: the picture has a background of its own (no transparent pixel), so it is never recoloured.
export type LiveLogoItem = {src: string; dark?: string; opaque?: boolean};

// Logos of a widget: `items` ({src, dark?}); older layouts keep `logos`.
export function liveLogoItems(props: LiveWidget["props"]): LiveLogoItem[] {
    if (Array.isArray(props.items)) {
        return props.items.flatMap(item => item && typeof item === "object" && typeof (item as LiveLogoItem).src === "string"
            ? [{src: (item as LiveLogoItem).src, ...(typeof (item as LiveLogoItem).dark === "string" ? {dark: (item as LiveLogoItem).dark} : {}), ...((item as LiveLogoItem).opaque === true ? {opaque: true} : {})}] : []);
    }
    return Array.isArray(props.logos) ? props.logos.filter((value): value is string => typeof value === "string").map(src => ({src})) : [];
}

// Every logo sits in an equal-height box (contain-fit, at most 4:1). In
// “Single colour” the logo is a CSS mask filled with the theme ink; the dark
// theme uses a logo's own dark file when it has one. A fixed block may wrap
// into 2–3 rows (a sponsors' wall).
function LiveLogos({widget, edit, sample, theme}: {widget: LiveWidget; edit: boolean; sample: boolean; theme: LiveLayout["theme"]}) {
    // A logo that does not load leaves no empty slot behind.
    const t = useT()
    const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set());
    const items = liveLogoItems(widget.props);
    const shown = items.flatMap(item => {
        const url = liveLogoURL(theme === "dark" && item.dark ? item.dark : item.src);
        return url && !broken.has(url) ? [{url, opaque: item.opaque === true && !(theme === "dark" && item.dark)}] : [];
    });
    // With sample data and no logo at all, the platform crest stands in. The
    // event logo never does: an organizers block without logos is no block.
    const images = shown.length ? shown : sample ? [crest.src, crest.src, crest.src].map(url => ({url, opaque: false})) : [];
    // No logo at all: the screen shows nothing rather than a lonely caption.
    if (!images.length && !edit) return null;
    const carousel = widget.props.mode === "carousel" && images.length > 1;
    const rows = !carousel && [2, 3].includes(Number(widget.props.rows)) ? Math.min(Number(widget.props.rows), images.length) : 1;
    // Logos keep their own colours; “One colour” is the organizer's choice, and never for a picture with a background.
    const mono = widget.props.color === "mono";
    const duration = widget.props.speed === "slow" ? "80s" : widget.props.speed === "fast" ? "30s" : "50s";
    const caption = captionOf(widget, t("live.logos.title"));
    return <div className={`live-logos${carousel ? " live-logos--carousel" : ""}${mono ? " live-logos--mono" : ""}${rows > 1 ? " live-logos--rows" : ""}`}
        style={{"--live-logo-count": images.length, "--live-logo-rows": rows, "--live-logo-cols": Math.ceil(images.length / rows)} as CSSProperties}>
        {caption !== null && <h2>{caption}</h2>}
        <div className="live-logos__track">
            <div style={carousel ? {animationDuration: duration, animationPlayState: widget.props.paused === true || edit ? "paused" : "running"} : undefined}>
                {(carousel ? [...images, ...images] : images).map(({url, opaque}, index) => <span key={`${url}-${index}`} className="live-logo">
                    <img src={url} alt={index < images.length ? t("live.logos.alt") : ""} aria-hidden={index >= images.length || undefined} className={opaque ? "is-opaque" : undefined}
                        onError={() => setBroken(current => new Set(current).add(url))} />
                </span>)}
            </div>
        </div>
    </div>;
}

function LiveTimer({widget, event, stages, now, results, note, metrics, named, edit}: {widget: LiveWidget; event: PublicEventInfo; stages: LiveStage[]; now: number; results?: ManageResultsSnapshot; note: LiveNote | null; metrics: LiveMetrics; named: boolean; edit: boolean}) {
    const t = useT()
    const [ref, size] = useElementSize<HTMLDivElement>();
    const state = liveTimerState(widget.props, event, stages, now, results?.Freeze.FrozenAt ?? null, named);
    const digits = liveTimerDigits(state, now, widget.props.showSeconds !== false, liveTimerDigitMode(widget.props.digits));
    const zero = liveTimerZero(state, widget.props.atZero, widget.props.zeroText);
    // “At zero → Hide”: the block stays empty on the screen; the editor keeps a quiet hint.
    const hidden = digits === null && zero === null;
    const shown = digits ?? zero ?? (edit ? t("live.timer.hiddenAtZero") : "");
    const urgency = liveTimerUrgency(state, now, Number(widget.props.lastMinutes) || 0);
    const custom = typeof widget.props.label === "string" ? widget.props.label.trim() : "";
    // In the last minute the label gives its room to the digits.
    const label = widget.props.showLabel === false || urgency === "final" || hidden ? null : custom || state.label || null;
    const labelSize = (["s", "m", "l"] as const).find(value => value === widget.props.labelSize) ?? "m";
    const words = digits !== null && liveTimerDigitMode(widget.props.digits) === "words";
    const fit = liveTimerFit({width: size.width, height: size.height, digits: shown.length, label, labelSize, badge: note?.text ?? null, labelMin: metrics.caption, digitsMin: metrics.timer, labelMax: metrics.display * 1.25});
    const className = ["live-timer", urgency !== "calm" ? `live-timer--${urgency}` : "", hidden ? "live-timer--hidden" : ""].filter(Boolean).join(" ");
    if (hidden && !edit) return <div className={className} ref={ref} />;
    return <div className={className} ref={ref} data-align={liveAlign(widget, "right")}>
        {label && fit.labelShown && <small style={{fontSize: fit.label}}><TimeLabel label={label} name={!custom && state.mode === "countdown" ? state.name : null} /></small>}
        {note && !fit.labelShown && <NoteBadge note={note} size={fit.badge} />}
        <strong className={digits && !words ? undefined : "live-timer__word"} style={{fontSize: fit.digits}}>{shown}</strong>
        {note && fit.labelShown && <NoteBadge note={note} size={fit.badge} />}
    </div>;
}

function LiveTitle({widget, event, logo, stages, now, note, metrics}: {widget: LiveWidget; event: PublicEventInfo; logo: string | null; stages: LiveStage[]; now: number; note: LiveNote | null; metrics: LiveMetrics}) {
    useLang()
    const [ref, size] = useElementSize<HTMLDivElement>();
    const text = typeof widget.props.subtitle === "string" ? widget.props.subtitle.trim() : "";
    // “Current stage”: the running stage (or the next one); the own text otherwise.
    const subtitle = widget.props.subtitleStage === true ? liveStageSubtitle(stages, now) || text : text;
    // A logo that does not load (an unpublished event's logo on a screen with no session) leaves no empty tile.
    const [logoBroken, setLogoBroken] = useState(false);
    const shownLogo = widget.props.showLogo === false || logoBroken ? null : logo;
    const fit = liveTitleFit({width: size.width, height: size.height, name: event.Name, subtitle: !!subtitle || !!note, logo: !!shownLogo, subtitleMin: metrics.caption});
    return <div className="live-title" ref={ref} data-align={liveAlign(widget, "left")}>
        {shownLogo && <span className="live-title__logo" style={{height: fit.logo}}><img src={shownLogo} alt="" onError={() => setLogoBroken(true)} /></span>}
        <div>
            <strong style={{fontSize: fit.name}}>{event.Name}</strong>
            {(subtitle || note) && <span style={{fontSize: fit.subtitle}}>{note ? <NoteBadge note={note} /> : subtitle}</span>}
        </div>
    </div>;
}

type LiveTeamRow = NonNullable<ManageResultsSnapshot["Scoreboard"]>[number];

// “Columns”: a wide table splits its page into two columns side by side.
// “Progress”: what a table row adds to its name and points.
export type LiveTableProgress = {
    // The bar under the name (“Under the name”) or a «1600/2100» cell with the bar
    // in place of the points (“In the points column”); null without “Points bars”.
    bars: "name" | "points" | null;
    // The “Flags” cell: solved of the published tasks; 0 hides it.
    flagsTasks: number;
    initials: boolean;
    // “Big tasks”: one column each, as many as fit; empty without the switch or without data.
    tasks: BigTask[];
};
type BigTask = NonNullable<ManageResultsSnapshot["BigTasks"]>[number];

// Share of a table column the big task columns take at most, and the narrowest one in body-text sizes.
const tasksShare = 0.4;
const taskCellBody = 4.6;

// How many big task columns fit a table of this width.
export function liveTaskColumns(width: number, body: number, tasks: number): number {
    return Math.max(0, Math.min(tasks, Math.floor(width * tasksShare / (body * taskCellBody))));
}

// Shares of a table column the progress cells take, so the name keeps the rest.
function progressShare(cells: number): number {
    return cells === 2 ? 0.27 : cells === 1 ? 0.32 : 0;
}

function TableColumn({rows, pinned, rating, width, rowHeight, metrics, rankChars, pointsChars, event, highlight, marker, images, legend, paint, barMax, progress}: {
    rows: LiveTeamRow[]; pinned: number;
    // The overall rating: the points column is the rating with the points beside it; `pick` opens the parts of a team (a page).
    rating: {pick: ((id: string) => void) | null; picked: string | null; inline: LiveRating | null} | null; width: number; rowHeight: number; metrics: LiveMetrics; rankChars: number; pointsChars: number; event: PublicEventInfo;
    highlight: LiveHighlight; marker: LiveMarker; images: string[] | null;
    // “Chart legend”: the line colour of each team the chart draws.
    legend: Map<string, string> | null;
    // The team colour of every team in the top 15 (the chart's colours), for the initials circles.
    paint: Map<string, string>;
    // The points a full bar stands for; null without “Points bars”.
    barMax: number | null;
    progress: LiveTableProgress;
}) {
    const t = useT()
    const medals = highlight === "medals";
    const pointsCell = progress.bars === "points" && barMax !== null;
    const flags = progress.flagsTasks > 0;
    const cellWidth = width * progressShare(Number(pointsCell) + Number(flags));
    // With the rating on, the rating wins: the task columns take only what a narrower share of the width allows.
    const taskCount = liveTaskColumns(rating ? width * 0.7 : width, metrics.body, progress.tasks.length);
    const tasks = progress.tasks.slice(0, taskCount);
    const taskCell = taskCount ? Math.min(width * tasksShare / taskCount, width * 0.14) : 0;
    const rest = width - cellWidth * (Number(pointsCell) + Number(flags)) - taskCell * taskCount;
    // A medal, cup or picture is wider than one or two digits; the «1600/2100»
    // cell replaces the points column.
    const onPage = useContext(LiveReaderContext)?.stack === true;
    const fit = liveTableFit({width: rest, rowHeight: onPage ? Math.min(rowHeight, metrics.body * liveRowLeading) : rowHeight, body: metrics.body, rankChars: marker !== "numbers" ? Math.max(rankChars, 2.6) : rankChars, pointsChars: pointsCell ? 0 : pointsChars,
        names: rows.map(team => team.TeamName), nameLead: progress.initials ? avatarLead : 0, measure: measureName});
    // Progress cells read a line of text over the strip: both fit the row.
    const cellFont = Math.max(0, Math.min(fit.font * 0.8, rowHeight / 2.6));
    const pad = cellFont * 0.6;
    const strip = Math.max(0, cellWidth - 2 * pad);
    const valueChars = 2 * pointsChars + 1;
    const pointsFont = Math.min(cellFont, Math.max(0, strip - cellFont * 1.6) / (valueChars * 0.62));
    // The points column is never narrower than its own heading (the heading is larger than the digits of a short row).
    const pointsHead = t(rating ? "live.table.rating" : "live.table.points");
    const pointsColumn = Math.max(fit.pointsWidth, measureName(pointsHead, metrics.caption) + metrics.caption * 1.1);
    const flagsMode = liveFlagsMode(strip, progress.flagsTasks, fit.font);
    const square = liveFlagsSquare(strip, progress.flagsTasks, fit.font);
    const head = event.Participation === 1 ? t("live.table.team") : t("live.table.participant");
    // A team that moves up or down slides to its new row; a new row fades in.
    const body = useRef<HTMLTableSectionElement>(null);
    useRowMotion(body, `${rowHeight}:${width}`);
    return <table className={`live-table${medals ? " live-table--medals" : highlight === "none" ? " live-table--plain" : ""}`} style={{"--live-row-font": `${fit.font}px`} as CSSProperties}>
        <colgroup><col style={{width: fit.rankWidth}} /><col />{pointsCell ? <col style={{width: cellWidth}} /> : <col style={{width: pointsColumn}} />}{flags && <col style={{width: cellWidth}} />}{tasks.map(task => <col key={task.ID} style={{width: taskCell}} />)}</colgroup>
        <thead><tr style={{height: metrics.caption * liveHeaderRow}}><th>{t("live.table.rank")}</th><th>{head}</th><th className="live-table__points">{pointsHead}</th>{flags && <th>{t("live.table.flags")}</th>}{tasks.map(task => <th key={task.ID} className="live-table__task" data-overflow-tip={task.Name}>{task.Name}</th>)}</tr></thead>
        <tbody ref={body} style={{fontSize: fit.font}}>{rows.map((team, index) => {
            return <Fragment key={team.TeamID}><tr data-row={team.TeamID} style={{height: rowHeight}}
            className={[team.Rank === 1 ? "is-lead" : "", team.Rank >= 1 && team.Rank <= 3 ? `is-top is-place-${team.Rank}` : "", index === pinned - 1 ? "is-pinned-last" : ""].filter(Boolean).join(" ") || undefined}>
            <td><LivePlaceMark place={team.Rank} marker={marker} images={images} /></td>
            <td className={fit.names[index].lines === 2 ? "live-table__name is-wrap" : "live-table__name"} style={{fontSize: fit.names[index].font}} data-overflow-tip={team.TeamName}>
                {legend?.has(team.TeamID) && <i className="live-table__legend" style={{background: legend.get(team.TeamID)}} aria-hidden="true" />}
                {progress.initials && <i className="live-table__avatar" style={{"--live-avatar": paint.get(team.TeamID) ?? "var(--ib-live-other)"} as CSSProperties} aria-hidden="true">{liveInitials(team.TeamName)}</i>}
                <span className="live-table__label">{rating?.pick ? <button type="button" className="live-table__pick" aria-expanded={rating.picked === team.TeamID} onClick={() => rating.pick?.(team.TeamID)}>{team.TeamName}</button> : team.TeamName}</span>
                {barMax !== null && !pointsCell && <span className="live-table__bar" aria-hidden="true"><i style={{"--live-bar": Math.max(0, Math.min(1, team.Points / barMax))} as CSSProperties} /></span>}
            </td>
            {pointsCell ? <td className="live-table__progress" style={{paddingInline: pad}}>
                <span className="live-table__line" style={{fontSize: cellFont}}>
                    <Coins aria-hidden="true" />
                    <b style={{fontSize: pointsFont}}><CountedPoints points={team.Points} max={barMax} /></b>
                </span>
                <span className="live-table__track"><i style={{"--live-bar": Math.max(0, Math.min(1, team.Points / barMax))} as CSSProperties} /></span>
            </td> : rating ? <td className="live-table__points"><b>{liveRatingText(team.Points)}</b>{"Beside" in team && <small>{livePoints(Number(team.Beside))}</small>}</td>
                : <td className="live-table__points"><CountedPoints points={team.Points} /></td>}
            {flags && <LiveFlagsCell solved={team.Solved} tasks={progress.flagsTasks} mode={flagsMode} square={square} font={cellFont} pad={pad} />}
            {tasks.map((task, column) => <LiveTaskCell key={task.ID} task={task} done={team.TaskDone?.[column]} first={task.FirstTeamID === team.TeamID} font={cellFont} pad={pad} />)}
        </tr>
            {rating?.inline && rating.picked === team.TeamID && (() => {
                const entry = rating.inline.Entries.find(item => item.TeamID === team.TeamID);
                return entry ? <tr className="live-rating-parts-row" style={{height: rowHeight * (rating.inline.Scopes.length + 1)}}><td colSpan={3 + Number(flags) + tasks.length}><RatingPartsBody rating={rating.inline} entry={entry} /></td></tr> : null;
            })()}
            </Fragment>;})}</tbody>
    </table>;
}
// Points count up to a new score instead of jumping.
function CountedPoints({points, max}: {points: number; max?: number}) {
    const t = useT()
    const shown = livePoints(useCountTo(points));
    return max === undefined ? shown : t("live.table.pointsOf", {points: shown, max: livePoints(max)});
}

// The avatar before a name, in row-text sizes (its width and the gap after it).
const avatarLead = 1.75;

// “Flags”: the count over a strip of the solved tasks, filled in order. The
// strip spans the cell in every mode, so the count ends where it ends.
function LiveFlagsCell({solved, tasks, mode, square, font, pad}: {solved: number; tasks: number; mode: ReturnType<typeof liveFlagsMode>; square: number; font: number; pad: number}) {
    const t = useT()
    const done = Math.max(0, Math.min(tasks, solved));
    return <td className="live-table__progress" style={{paddingInline: pad}}>
        <span className="live-table__line" style={{fontSize: font}}>
            <Flag aria-hidden="true" />
            <b>{t("live.table.flagsOf", {solved: done, tasks})}</b>
        </span>
        {mode === "bar" ? <span className="live-table__track"><i style={{"--live-bar": done / tasks} as CSSProperties} /></span>
            : <span className={`live-table__flags is-${mode}`} style={mode === "squares" ? {"--live-flag": `${square}px`} as CSSProperties : undefined}>
                {Array.from({length: tasks}, (_, index) => <i key={index} className={index < done ? "is-done" : undefined} />)}
            </span>}
    </td>;
}

// “Big tasks”: how many questions of the task the team solved, over a thin strip; the team that finished the task
// first carries a cup.
function LiveTaskCell({task, done, first, font, pad}: {task: BigTask; done: number | undefined; first: boolean; font: number; pad: number}) {
    const t = useT()
    if (done === undefined || task.Total <= 0) return <td className="live-table__progress" style={{paddingInline: pad}} />;
    const solved = Math.max(0, Math.min(task.Total, done));
    return <td className="live-table__progress" style={{paddingInline: pad}}>
        <span className="live-table__line" style={{fontSize: font}}>
            {first && <Trophy aria-label={t("live.table.taskFirst")} role="img"><title>{t("live.table.taskFirst")}</title></Trophy>}
            <b>{t("live.table.flagsOf", {solved, tasks: task.Total})}</b>
        </span>
        <span className={solved === task.Total ? "live-table__track is-full" : "live-table__track"}><i style={{"--live-bar": solved / task.Total} as CSSProperties} /></span>
    </td>;
}

// The standing of one team in every part that counts: whose it is, then the rating and the place in each part.
function RatingPartsBody({rating, entry}: {rating: LiveRating; entry: LiveRating["Entries"][number]}) {
    const t = useT()
    const name = entry.NameHidden ? t("scoreboard.nameHidden") : entry.TeamName;
    return <div className="live-rating-parts" role="group" aria-label={name} style={{"--live-parts": rating.Scopes.length + 1} as CSSProperties}>
        <h3>{name}</h3>
        {rating.Scopes.map(scope => {
            const part = entry.Parts.find(item => item.PartID === scope.PartID);
            return <p key={scope.PartID}><span>{scope.Name}</span>{part ? <><b>{liveRatingText(part.Rating)}</b><small>{t("live.table.partPlace", {place: part.Place})}</small></> : <small>{t("live.table.noPart")}</small>}</p>;
        })}
    </div>;
}

// In a table of fixed height the standing lies over the rows below the pressed one, or above it when there is no room.
function RatingPartsFloat({rating, entry}: {rating: LiveRating; entry: LiveRating["Entries"][number]}) {
    const ref = useRef<HTMLDivElement>(null);
    const [top, setTop] = useState<number | null>(null);
    useLayoutEffect(() => {
        const panel = ref.current, container = panel?.parentElement;
        const row = container?.querySelector(`tr[data-row="${entry.TeamID}"]`);
        if (!panel || !container || !row) return;
        const box = container.getBoundingClientRect(), at = row.getBoundingClientRect();
        const below = at.bottom - box.top;
        setTop(below + panel.offsetHeight <= box.height ? below : Math.max(0, at.top - box.top - panel.offsetHeight));
    }, [entry.TeamID, rating]);
    return <div ref={ref} className="live-rating-float" style={{top: top ?? 0, visibility: top === null ? "hidden" : undefined}}><RatingPartsBody rating={rating} entry={entry} /></div>;
}

// The places a table shows: “Start from place 4” skips the podium, “Top
// N only” stops after N places (no paging past them).
export function liveTableSource<T>(teams: T[], props: LiveWidget["props"]): {rows: T[]; offset: number} {
    const offset = Number(props.offset) === 3 ? 3 : 0;
    const limit = Math.max(0, Math.floor(Number(props.limit) || 0));
    return {rows: teams.slice(offset, limit ? offset + limit : undefined), offset};
}

// The table is empty when the board has no visible teams, or when it starts after the podium and every team stands there.
function liveTableEmptyKey(teamEvent: boolean, onPodium: boolean): string {
    if (onPodium) return teamEvent ? "live.table.emptyAfterPodium" : "live.table.emptyAfterPodiumParticipants";
    return teamEvent ? "live.table.empty" : "live.table.emptyParticipants";
}

function LiveTable({widget, event, results, now, metrics, edit, suffix, legend, paint}: {widget: LiveWidget; event: PublicEventInfo; results?: ManageResultsSnapshot; now: number; metrics: LiveMetrics; edit: boolean; suffix: string; legend: Map<string, string> | null; paint: Map<string, string>}) {
    // A reader of a page turns the pages by hand; a phone shows the whole list.
    const t = useT()
    const reader = useContext(LiveReaderContext);
    // The overall rating instead of the points (a table with the switch): for the whole event, or for one part the reader picks.
    const ratingOn = widget.props.rating === true;
    const [scope, setScope] = useState(liveRatingEvent);
    const [picked, setPicked] = useState<string | null>(null);
    const rating = ratingOn ? results?.Rating ?? (edit ? liveSampleRating(results?.Scoreboard ?? []) : undefined) : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the helpers inside read the language; t changes with it
    const ratingRows = useMemo(() => rating ? liveRatingRows(rating, scope) : [], [t, rating, scope]);
    // The editor draws the columns of big tasks from sample tasks: a screen being laid out is not told the real ones.
    const sampleTasks = edit && widget.props.showTasks === true && !results?.BigTasks?.length;
    const teams: LiveTeamRow[] = useMemo(() => {
        if (ratingOn) return ratingRows;
        const board = results?.Scoreboard ?? [];
        return sampleTasks ? board.map(team => ({...team, TaskDone: liveSampleTaskDone(team.Rank)})) : board;
    }, [ratingOn, ratingRows, results?.Scoreboard, sampleTasks]);
    const {rows: source, offset} = liveTableSource(teams, widget.props);
    const manual = reader !== null && !edit;
    // A second press or Esc closes the standing of a team.
    useEffect(() => {
        if (!picked) return;
        const close = (event: KeyboardEvent) => {if (event.key === "Escape") setPicked(null);};
        document.addEventListener("keydown", close);
        return () => document.removeEventListener("keydown", close);
    }, [picked]);
    const [turned, setTurned] = useState(0);
    const wholeList = manual && reader.stack;
    // On a phone the standing of a team opens in the list and pushes the rows below it down: it takes rows of its own.
    const panelRows = wholeList && picked && rating ? rating.Scopes.length + 1 : 0;
    const setExtra = reader?.setExtra;
    useEffect(() => {
        setExtra?.(widget.id, panelRows);
        return () => setExtra?.(widget.id, 0);
    }, [setExtra, widget.id, panelRows]);
    const columns = Number(widget.props.columns) === 2 && !wholeList ? 2 : 1;
    const pageSize = wholeList ? Math.max(1, source.length) : Math.max(1, Number(widget.props.rowsPerPage) || 10);
    const pageSeconds = Math.max(1, Number(widget.props.pageSeconds) || 10);
    const timed = liveTablePageAt(now, pageSeconds, edit);
    // Pinning keeps places 1–N; a table that starts after the podium has none.
    const pinTop = offset ? 0 : livePinTop(widget.props.pinTop);
    const pages = liveTablePage(source, {pageSize: pageSize * columns, pinTop, page: 0}).pageCount;
    const page = manual ? Math.min(Math.max(0, turned), pages - 1) : timed.page;
    const elapsed = timed.elapsed;
    const view = liveTablePage(source, {pageSize: pageSize * columns, pinTop, page});
    const paged = view.pageCount > 1;
    const title = captionOf(widget, ratingOn ? t("live.table.ratingTitle") : t("live.table.title", {suffix}));
    const range = t("live.table.range", {from: view.from + offset, to: view.to + offset, total: offset + source.length});
    const caption = title === null ? null : <>
        <span>{title}</span>
        {ratingOn && manual && rating && rating.Scopes.length > 1 && <SelectMenu className="live-list__scope" ariaLabel={t("live.table.ratingFor")} value={scope} onChange={next => {setScope(next); setPicked(null); setTurned(0);}}
            options={[{value: liveRatingEvent, label: t("live.table.ratingEvent")}, ...rating.Scopes.map(item => ({value: item.PartID, label: partLabel(item, rating.Scopes)}))]} />}
        {paged && (manual && !wholeList
            ? <span className="live-list__pager">
                <button type="button" aria-label={t("live.table.prev")} disabled={page <= 0} onClick={() => setTurned(page - 1)}><ChevronLeft aria-hidden="true" /></button>
                <span className="live-list__range">{range}</span>
                <button type="button" aria-label={t("live.table.next")} disabled={page >= view.pageCount - 1} onClick={() => setTurned(page + 1)}><ChevronRight aria-hidden="true" /></button>
            </span>
            : <span className="live-list__range">{range}</span>)}
    </>;
    const rankChars = String(teams.at(-1)?.Rank ?? 1).length;
    const pointsChars = ratingOn ? Math.max(...ratingRows.map(team => liveRatingText(team.Points).length + livePoints(team.Beside).length * 0.7 + 1), 5) : Math.max(...teams.map(team => livePoints(team.Points).length), 1);
    const split = Array.from({length: columns}, (_, index) => view.rows.slice(index * pageSize, (index + 1) * pageSize));
    const highlight = liveHighlightOf(widget);
    const marker = liveMarkerOf(widget);
    const images = livePlaceImages(widget);
    const shownLegend = widget.props.showLegend === true ? legend : null;
    const barMax = widget.props.showBars === true && !ratingOn ? liveMaxPoints(results) : null;
    const progress: LiveTableProgress = {
        bars: barMax === null ? null : widget.props.barsAt === "points" ? "points" : "name",
        flagsTasks: widget.props.showFlags === true && !ratingOn ? Math.max(0, results?.Tasks ?? 0) : 0,
        initials: widget.props.showInitials === true,
        tasks: widget.props.showTasks !== true ? [] : sampleTasks ? liveSampleBigTasks(teams[0]?.TeamID ?? null) : results?.BigTasks ?? [],
    };
    return <LiveList caption={caption} rows={pageSize + panelRows} header metrics={metrics} emptyKind={event.Participation === 1 ? "team" : "person"} empty={source.length ? null : ratingOn ? t("live.table.ratingEmpty") : t(liveTableEmptyKey(event.Participation === 1, teams.length > 0))} progress={paged && !edit && !manual ? {page, seconds: pageSeconds, elapsed} : null}>
        {(geometry, width) => {
            const gap = columns > 1 ? metrics.body * 1.2 : 0;
            const columnWidth = (width - gap * (columns - 1)) / columns;
            return <div className="live-table-columns" style={{gap}}>
                {split.map((rows, index) => <TableColumn key={index} rows={rows} pinned={index === 0 ? view.pinned : 0} rating={ratingOn ? {pick: manual && rating && rating.Scopes.length > 1 ? (id => setPicked(current => current === id ? null : id)) : null, picked, inline: wholeList && rating ? rating : null} : null} width={columnWidth} rowHeight={geometry.rowHeight}
                    metrics={metrics} rankChars={rankChars} pointsChars={pointsChars} event={event} highlight={highlight} marker={marker} images={images} legend={shownLegend} paint={paint} barMax={barMax} progress={progress} />)}
                {picked && rating && !wholeList && (() => {
                    const entry = rating.Entries.find(item => item.TeamID === picked);
                    return entry ? <RatingPartsFloat rating={rating} entry={entry} /> : null;
                })()}
            </div>;
        }}
    </LiveList>;
}

// “Latest solves”, or in “First solves” only the first solve of
// each task (first blood), newest first.
export function liveSolveItems(timeline: ManageResultsSnapshot["Timeline"], mode: unknown, rows: number): ManageResultsSnapshot["Timeline"] {
    const sorted = timeline.filter(item => item.Points >= 0).sort((a, b) => a.SolvedAt.localeCompare(b.SolvedAt));
    const firsts = new Map<string, typeof sorted[number]>();
    for (const item of sorted) if (!firsts.has(item.EventChallengeID)) firsts.set(item.EventChallengeID, item);
    const items = mode === "first" ? [...firsts.values()] : sorted;
    return items.sort((a, b) => b.SolvedAt.localeCompare(a.SolvedAt)).slice(0, rows);
}

// A solve row reads «team · task  +points  time» on one line: the text grows
// with the row height, but no further than about 34 characters fit the width.
export function liveSolvesFont(rowFont: number, width: number, body: number): number {
    return Math.max(Math.min(rowFont, body), Math.min(rowFont, width / (34 * 0.56)));
}

function LiveSolves({widget, results, metrics, suffix, participation}: {widget: LiveWidget; results?: ManageResultsSnapshot; metrics: LiveMetrics; suffix: string; participation: PublicEventInfo["Participation"]}) {
    const t = useT()
    const onPage = useContext(LiveReaderContext)?.stack === true;
    const names = new Map((results?.Scoreboard ?? []).map(team => [team.TeamID, team.TeamName]));
    const rows = Math.max(1, Number(widget.props.rows) || 5);
    const first = widget.props.mode === "first";
    const items = liveSolveItems(results?.Timeline ?? [], widget.props.mode, rows);
    const caption = captionOf(widget, t(first ? "live.solves.firstTitle" : "live.solves.title", {suffix}));
    return <LiveList caption={caption} rows={rows} header={false} metrics={metrics} emptyKind="task" empty={items.length ? null : t("live.solves.empty")}>
        {(geometry, width) => <ol className="live-solves" style={{fontSize: liveSolvesFont(Math.min(geometry.rowFont, onPage ? metrics.body : geometry.rowFont), width, metrics.body)}}>{items.map((item, index) => <li key={`${item.EventTeamID}-${item.EventChallengeID}-${index}`} style={{height: geometry.rowHeight}}>
            <span>{tRich("live.solves.row", {team: <strong>{names.get(item.EventTeamID) ?? (participation === 1 ? t("live.table.team") : t("live.table.participant"))}</strong>, task: <em>{item.ChallengeName}</em>})}</span>
            {/* First solves are about the task: no points, the room goes to its name. */}
            {!first && <b>{t("live.solves.points", {points: livePoints(item.Points)})}</b>}<time>{clockLabel(item.SolvedAt)}</time>
        </li>)}</ol>}
    </LiveList>;
}

// The chart draws the first `lines` places, each in its team colour.
export function liveChartLegend(results: ManageResultsSnapshot | undefined, lines: number, background: string): Map<string, string> {
    const count = Math.min(liveChartMaxLines, Math.max(1, lines));
    const colors = teamColors(results, background);
    return new Map((results?.Scoreboard ?? []).slice(0, count).flatMap(team => colors.has(team.TeamID) ? [[team.TeamID, colors.get(team.TeamID)!] as const] : []));
}

const liveResultsBlocks = new Set<LiveWidget["type"]>(["chart", "table", "solves", "podium", "facts"]);

function WidgetContent({widget, event, stages, results, now, theme, edit, sample, metrics, note, suffix, named, legend, paint}: {
    widget: LiveWidget; event: PublicEventInfo; stages: LiveStage[]; results?: ManageResultsSnapshot; now: number; theme: LiveLayout["theme"]; edit: boolean; sample: boolean; metrics: LiveMetrics;
    // The note this widget carries (the timer, else the title): no connection or the freeze.
    note: LiveNote | null;
    // The freeze note of the captions (none while a badge shows it) and whether the timer names the stage.
    suffix: string; named: boolean;
    // The chart's line colour per team, for a table legend; null without a chart.
    legend: Map<string, string> | null;
    // The team colours of the top 15, as on the chart (teams lower down are «others»).
    paint: Map<string, string>;
}) {
    const t = useT()
    const logo = resolveEventLogoURL(event.LogoURL);
    if (widget.type === "title") return <LiveTitle widget={widget} event={event} logo={logo} stages={stages} now={now} note={note} metrics={metrics} />;
    if (widget.type === "timer") return <LiveTimer widget={widget} event={event} stages={stages} now={now} results={results} note={note} metrics={metrics} named={named} edit={edit} />;
    // Until the first results arrive, a data block shows the event logo, not «no results yet».
    if (!edit && !sample && !results && liveResultsBlocks.has(widget.type)) return <EventLoading event={event} compact label={t("live.loading")} />;
    if (widget.type === "chart") return <LiveChart widget={widget} event={event} results={results} now={now} theme={theme} sample={sample} metrics={metrics} suffix={suffix} />;
    // Until Attack-Defense exists the A/D table renders nothing on the screen.
    if (widget.type === "ad_table") return edit ? <div className="live-retired"><strong>{liveWidgetLabels().ad_table}</strong><span>{t("live.retired")}</span></div> : null;
    if (widget.type === "table") return <LiveTable widget={widget} event={event} results={results} now={now} metrics={metrics} edit={edit} suffix={suffix} legend={legend} paint={paint} />;
    if (widget.type === "solves") return <LiveSolves widget={widget} results={results} metrics={metrics} suffix={suffix} participation={event.Participation} />;
    if (widget.type === "announcement") return <LiveAnnouncement widget={widget} metrics={metrics} />;
    if (widget.type === "logos") return <LiveLogos widget={widget} edit={edit} sample={sample} theme={theme} />;
    if (widget.type === "qr") return <LiveQR value={typeof widget.props.value === "string" ? widget.props.value : typeof widget.props.url === "string" ? widget.props.url : ""}
        caption={typeof widget.props.caption === "string" ? widget.props.caption : ""} />;
    if (widget.type === "podium") return <LivePodium widget={widget} event={event} results={results} metrics={metrics} caption={captionOf(widget, t("live.podium.title"))} />;
    if (widget.type === "facts") return <LiveFactsBlock widget={widget} event={event} results={results} metrics={metrics} caption={captionOf(widget, t("live.facts.title"))} />;
    if (widget.type === "stages") return <LiveStagesBlock widget={widget} event={event} stages={stages} now={now} metrics={metrics} caption={captionOf(widget, t("live.stages.title"))} sample={sample} />;
    if (widget.type === "clock") return <LiveClock widget={widget} now={now} metrics={metrics} />;
    return null;
}

// “Announcement”: the text fills its block, on one line or two.
function LiveAnnouncement({widget, metrics}: {widget: LiveWidget; metrics: LiveMetrics}) {
    const t = useT()
    const [ref, size] = useElementSize<HTMLDivElement>();
    const text = typeof widget.props.text === "string" && widget.props.text.trim() || t("live.announcement.placeholder");
    const fit = liveAnnouncementFit({width: size.width, height: size.height, chars: text.length, display: metrics.display});
    return <div className="live-announcement" ref={ref} data-align={liveAlign(widget, "center")}>
        <span className={fit.lines === 2 ? "is-wrap" : undefined} style={size.width ? {fontSize: fit.font} : undefined}>{text}</span>
    </div>;
}

export type LiveGhost = {x: number; y: number; w: number; h: number; ok: boolean};

// Text sizes of one block: the canvas size, the screen text scale and the
// block's own “Text size”.
function blockMetrics(height: number, width: number, textScale: number, profile: LiveTextProfile, stacked = false): LiveMetrics {
    const size = (role: "caption" | "body" | "display") => liveTextSize(role, height, textScale, width || undefined, profile, stacked).effective;
    return {caption: size("caption"), body: size("body"), display: size("display"), timer: liveTextFloors[profile].timer};
}

// A person looking for their team on a page (a results block), not a hall: the tables do not turn pages by themselves,
// a phone gets the whole list.
// setExtra: a table of a phone tells the canvas how many rows its open panel takes, so the block grows with it.
const LiveReaderContext = createContext<{stack: boolean; setExtra: (widgetID: string, rows: number) => void} | null>(null);

// A screen read on a phone page is no projector picture: the text of the site, rows of one finger.
const pageSizes = {caption: 13, body: 14, display: 18};
const pageRow = 36;
// The air of a block around its content.
const pagePadding = 12;
const pageCaption = pageSizes.caption * liveCaptionBlock;

// The height in px of a block of such a page: what its own content takes.
function pageBlockHeight(widget: LiveWidget, rows: number, teams: number, parts: number): number {
    const props = widget.props;
    if (widget.type === "table") return rows ? Math.ceil(pagePadding + pageCaption + pageSizes.caption * liveHeaderRow + rows * pageRow) : 160;
    if (widget.type === "chart") return 220 + 20 * Math.min(Number(props.lines) || 5, teams);
    if (widget.type === "solves") return Math.ceil(pagePadding + pageCaption + (Number(props.rows) || 5) * pageRow);
    if (widget.type === "stages") return Math.max(120, Math.ceil(pageCaption + parts * 44));
    if (widget.type === "logos") return Math.ceil(pageCaption + 80 * (Number(props.rows) || 1));
    if (widget.type === "title") return 72;
    if (widget.type === "timer" || widget.type === "clock") return 88;
    if (widget.type === "facts") return 96;
    if (widget.type === "announcement") return 96;
    return 220;
}

export function LiveCanvas({layout, event, stack = false, reader, stages = noStages, results, offlineSince = null, sample = false, nowOffset = 0, startClock = 0, selectedID, onSelect, edit = false, showGrid = false, onPointerDown, conflicts, warned, ghost, onDragOver, onDragLeave, onDrop}: {
    layout: LiveLayout; event: PublicEventInfo;
    // A phone: the blocks one under another in reading order, the text sized by the width.
    stack?: boolean;
    // A page read by a person, not a hall screen: the tables turn by hand and a phone gets the whole list.
    reader?: boolean;
    stages?: LiveStage[]; results?: ManageResultsSnapshot; sample?: boolean; selectedID?: string | null;
    // Since when the data is not live (the screen lost the connection), else null.
    offlineSince?: number | null;
    // The editor previews a scene at a moment of its state: the clock runs this far from now.
    nowOffset?: number;
    // The clock of a server-rendered first paint (0: the browser's clock fills it in).
    startClock?: number;
    onSelect?: (id: string) => void; edit?: boolean; showGrid?: boolean;
    onPointerDown?: (event: PointerEvent<HTMLButtonElement | HTMLSpanElement>, widget: LiveWidget, mode: "move" | LiveCorner) => void;
    conflicts?: Set<string>; warned?: Set<string>; ghost?: LiveGhost | null;
    onDragOver?: (event: DragEvent<HTMLDivElement>) => void; onDragLeave?: () => void; onDrop?: (event: DragEvent<HTMLDivElement>) => void;
}) {
    useLang()
    const [canvasRef, canvasSize] = useElementSize<HTMLDivElement>();
    const page = !!reader && stack;
    // Effective text sizes of this canvas: the same numbers as liveText.
    const profile = liveTextProfile(layout.screen);
    // One set of sizes per text size (S/M/L/XL), shared by the blocks that use it.
    const metricsBySize = useMemo(() => new Map(Object.values(liveTextSizes).map(size => {
        const scale = layout.screen.textScale * size;
        return [scale, blockMetrics(canvasSize.height, canvasSize.width, scale, profile, stack)] as const;
    })), [canvasSize.height, canvasSize.width, layout.screen.textScale, profile, stack]);
    const metricsFor = (widget: LiveWidget) => page ? {...pageSizes, timer: liveTextFloors[profile].timer} : metricsBySize.get(liveWidgetTextScale(layout.screen.textScale, widget)) ?? blockMetrics(canvasSize.height, canvasSize.width, layout.screen.textScale, profile, stack);
    const badgeHost = layout.widgets.some(widget => widget.type === "timer") ? "timer" : "title";
    // One freeze mark is enough: with a badge on screen the captions skip the note.
    const suffix = layout.widgets.some(widget => widget.type === badgeHost) ? "" : frozenSuffix(results);
    const note = liveNote(results, offlineSince);
    // The timer names the stage unless the title already shows it.
    const named = !layout.widgets.some(widget => widget.type === "title" && widget.props.subtitleStage === true);
    // The teams the screen's chart draws and their line colours: a table legend reads them.
    const chart = layout.widgets.find(widget => widget.type === "chart");
    const chartBackground = liveChartBackground(chart, event, layout.theme);
    const legend = useMemo(() => chart ? liveChartLegend(results, Number(chart.props.lines) || 5, chartBackground) : null, [chart, chartBackground, results]);
    const paint = useMemo(() => teamColors(results, chartBackground), [results, chartBackground]);
    const [clock, setClock] = useState(startClock);
    useEffect(() => {const frame = requestAnimationFrame(() => setClock(Date.now())); const timer = setInterval(() => setClock(Date.now()), 1000); return () => {cancelAnimationFrame(frame); clearInterval(timer);};}, []);
    const now = clock && clock + nowOffset;
    const style = useMemo(() => ({
        "--live-cols": layout.grid.cols, "--live-rows": layout.grid.rows, ...liveTextVars(layout.screen.textScale, profile, stack),
        ...(layout.theme === "dark" && (whiteTextContrast(event.Theme.Brand) ?? 21) < 4.5 ? {"--live-ink": "#16152B", "--live-dim": "#4D4B61", "--live-faint": "#4D4B61", "--live-line": "rgba(33,26,82,.2)", "--live-logo-filter": "brightness(0)"} : {}),
        ...liveBrandStyle(layout.brand, layout.theme, event),
        ...(page ? {"--live-u": "10px", ...Object.fromEntries(Object.entries(pageSizes).map(([role, size]) => [`--live-fs-${role}`, `${size}px`]))} : {}),
    } as CSSProperties), [layout.grid.cols, layout.grid.rows, layout.screen.textScale, layout.theme, layout.brand, event, profile, stack, page]);
    const ordered = useMemo(() => stack ? [...layout.widgets].sort((a, b) => a.y - b.y || a.x - b.x) : layout.widgets, [stack, layout.widgets]);
    const branded = liveBranded(layout.brand);
    // The screen's own logo replaces the event's on this screen.
    const shownEvent = layout.brand?.logo ? {...event, LogoURL: layout.brand.logo} : event;
    // Light theme: row 1 is the brand band; one-row widgets there sit on it,
    // taller ones cover it with the page colour.
    // A block's own colours (“Colours”): a fill class and the colour variables.
    const colors = useMemo(() => new Map(layout.widgets.map(widget => [widget.id, liveBlockColors(widget, event.Theme, layout.theme)])), [layout.widgets, layout.theme, event.Theme]);
    const place = (widget: LiveWidget) => {
        const own = colors.get(widget.id)?.className;
        return `live-widget live-widget--${widget.type}${!branded && layout.theme === "light" && widget.y === 1 ? widget.h === 1 ? " live-widget--band" : " live-widget--masked" : ""}${own ? ` ${own}` : ""}${selectedID === widget.id ? " is-selected" : ""}${conflicts?.has(widget.id) ? " is-conflict" : warned?.has(widget.id) ? " is-warned" : ""}`;
    };
    const [extraRows, setExtraRows] = useState<Record<string, number>>({});
    const setExtra = useCallback((widgetID: string, rows: number) => setExtraRows(current => (current[widgetID] ?? 0) === rows ? current : {...current, [widgetID]: rows}), []);
    const readerValue = useMemo(() => reader ? {stack, setExtra} : null, [reader, stack, setExtra]);
    // A reader's phone shows the whole table (within its limit): the block is as tall as its rows, each as tall as on a page of the table.
    const stackHeightOf = (widget: LiveWidget): number => {
        const base = liveStackHeight(widget, layout.grid.rows);
        if (widget.type !== "table") return base;
        // The freeze note wraps the caption of a phone's table onto a second line.
        const note = suffix ? 1.5 : 0;
        if (!reader) return base + note;
        const pageSize = Math.max(1, Number(widget.props.rowsPerPage) || 10);
        const rows = liveTableSource(results?.Scoreboard ?? [], widget.props).rows.length + (extraRows[widget.id] ?? 0);
        return (rows > 0 ? Math.round(base * (rows + 1.5) / (pageSize + 1.5) * 2) / 2 : base) + note;
    };
    // A block with its own text size scales the screen unit inside it.
    const blockStyle = (widget: LiveWidget): CSSProperties => {
        if (page) {
            const rows = widget.type === "table" ? liveTableSource(results?.Scoreboard ?? [], widget.props).rows.length + (extraRows[widget.id] ?? 0) : 0;
            // The freeze note wraps the caption onto a second line.
            const note = widget.type === "table" && suffix ? pageCaption : 0;
            return {height: pageBlockHeight(widget, rows, results?.Scoreboard.length ?? 0, stages.length) + note, ...colors.get(widget.id)?.style};
        }
        const scale = liveWidgetTextScale(layout.screen.textScale, widget);
        const place = stack ? {height: `calc(100cqw / ${liveStackUnits} * ${stackHeightOf(widget)})`} : {gridColumn: `${widget.x} / span ${widget.w}`, gridRow: `${widget.y} / span ${widget.h}`};
        return {...place, ...(scale !== layout.screen.textScale ? liveTextVars(scale, profile, stack) : {}), ...colors.get(widget.id)?.style};
    };
    const content = (widget: LiveWidget, editing: boolean) => <WidgetContent widget={widget} event={shownEvent} stages={stages} results={results} now={now} theme={layout.theme} edit={editing} sample={sample}
        metrics={metricsFor(widget)} note={widget.type === badgeHost ? note : null} suffix={suffix} named={named} legend={legend} paint={paint} />;
    return <LiveReaderContext.Provider value={readerValue}><div className={`live-canvas live-canvas--${layout.theme}${branded ? " live-canvas--branded" : ""}${branded && layout.brand?.image && liveLogoURL(layout.brand.image) ? " live-canvas--imaged" : ""}${stack ? " live-canvas--stack" : ""}${page ? " live-canvas--page" : ""}${showGrid ? " live-canvas--grid" : ""}${edit ? " live-canvas--edit" : ""}${layout.screen.uppercase ? " live-canvas--upper" : ""}`} style={style} ref={canvasRef} data-live={layout.theme} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
        {ordered.map(widget => edit ? <button key={widget.id} type="button" className={place(widget)} style={blockStyle(widget)} onClick={() => onSelect?.(widget.id)} onPointerDown={event => onPointerDown?.(event, widget, "move")}>
            {content(widget, true)}
            {liveCorners.map(corner => <span key={corner} className={`live-widget__corner live-widget__corner--${corner}`} role="presentation" data-corner={corner}
                onPointerDown={event => {event.stopPropagation(); onPointerDown?.(event, widget, corner);}} />)}
        </button> : <div key={widget.id} className={place(widget)} style={blockStyle(widget)}>{content(widget, false)}</div>)}
        {ghost && <div className={`live-drop-ghost${ghost.ok ? "" : " is-blocked"}`} style={{gridColumn: `${ghost.x} / span ${ghost.w}`, gridRow: `${ghost.y} / span ${ghost.h}`}} aria-hidden="true" />}
    </div></LiveReaderContext.Provider>;
}
