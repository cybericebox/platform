// @vitest-environment jsdom
import {afterEach, expect, it} from "vitest";
import {cleanup, render} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {defaultLiveLayout} from "@/api/manageLive";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {liveSampleResults} from "./liveSample";
import {LiveCanvas} from "./LiveCanvas";

afterEach(cleanup);

const event = {EventID: "e", Name: "Захід", Participation: 1, LogoURL: "", StartTime: new Date(Date.now() - 3600_000).toISOString(), FinishTime: null,
    Theme: {Brand: "#211A52", Accent: "", AccentLight: "#211A52", AccentDark: "#E6E6EE", AccentLive: "#FFFFFF", Version: 1}} as unknown as PublicEventInfo;
const table = {id: "t", type: "table" as const, x: 1, y: 1, w: 12, h: 7, props: {}};
const draw = (reader: boolean) => render(<QueryClientProvider client={new QueryClient()}><LiveCanvas layout={{...defaultLiveLayout(), widgets: [table]}} event={event} stack reader={reader} results={liveSampleResults(Date.now())} /></QueryClientProvider>);

it("draws a screen read on a phone in the site's sizes, as tall as its rows", () => {
    const {container} = draw(true);
    const canvas = container.querySelector<HTMLElement>(".live-canvas")!;
    expect(canvas.style.getPropertyValue("--live-fs-body")).toBe("14px");
    const teams = liveSampleResults(Date.now()).Scoreboard.length;
    expect(Number.parseFloat(container.querySelector<HTMLElement>(".live-widget")!.style.height)).toBeGreaterThanOrEqual(teams * 36);
});

it("leaves the projector screen on a phone as it is", () => {
    const {container} = draw(false);
    expect(container.querySelector(".live-canvas--page")).toBeNull();
    expect(container.querySelector<HTMLElement>(".live-widget")!.style.height).toContain("cqw");
});
