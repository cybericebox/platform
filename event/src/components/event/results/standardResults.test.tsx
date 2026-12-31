// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {defaultLiveLayout, type LiveLayout} from "@/api/manageLive";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {liveSampleResults} from "@/components/event/live/liveSample";
import {t} from "@/i18n/t";
import {standardScreen} from "./standardScreen";
import {axisTime, StandardResults} from "./StandardResults";

vi.mock("echarts-for-react", () => ({default: ({option}: {option: {series: unknown[]}}) => <div data-testid="chart" data-lines={option.series.length} />}));

afterEach(cleanup);

const widget = (type: "chart" | "table" | "title", y: number, props: Record<string, unknown> = {}) => ({id: type, type, x: 1, y, w: 12, h: 3, props});
const layout = (widgets: ReturnType<typeof widget>[]) => ({...defaultLiveLayout(), grid: {cols: 12, rows: 12}, widgets}) as LiveLayout;

describe("standardScreen", () => {
    it("takes the untouched standard screen, with or without the chart", () => {
        expect(standardScreen(layout([widget("chart", 1, {lines: 10}), widget("table", 6)]))).toEqual({lines: 10});
        expect(standardScreen(layout([widget("table", 1)]))).toEqual({lines: 0});
    });

    it("leaves a screen the organizer changed to be drawn as a screen", () => {
        expect(standardScreen(layout([widget("title", 1), widget("table", 6)]))).toBeNull();
        expect(standardScreen(layout([widget("chart", 1), widget("table", 6, {showBars: true})]))).toBeNull();
        expect(standardScreen(layout([widget("table", 1), widget("chart", 6)]))).toBeNull();
        expect(standardScreen({...layout([widget("table", 1)]), brand: {background: "#102030"}})).toBeNull();
    });
});

describe("axisTime", () => {
    it("names midnight by its day and any other moment by its hour", () => {
        expect(axisTime(new Date(2026, 11, 30).getTime())).toBe("30.12");
        expect(axisTime(new Date(2026, 11, 30, 18, 5).getTime())).toBe("18:05");
    });
});

describe("StandardResults", () => {
    const results = liveSampleResults(Date.now());
    const event = {Participation: 1, StartTime: new Date(Date.now() - 3600_000).toISOString(), FinishTime: null} as unknown as PublicEventInfo;

    it("shows the chart and every team with its solved count and points, none marked as the reader's", () => {
        const {container} = render(<StandardResults event={event} results={results} lines={10} theme="light" />);
        expect(screen.getByTestId("chart").dataset.lines).toBe(String(Math.min(10, results.Scoreboard.length)));
        expect(container.querySelectorAll("tbody tr")).toHaveLength(results.Scoreboard.length);
        expect(screen.getByText(t("results.standard.solved"))).toBeTruthy();
        expect(container.querySelector(".is-own")).toBeNull();
        expect(container.textContent).not.toMatch(/\d,\d/);
    });
});
