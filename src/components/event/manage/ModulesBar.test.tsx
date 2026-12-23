// @vitest-environment jsdom
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {ModulesBar} from "./ModulesBar";

const none = {Modules: 2, Unscheduled: [] as string[], Started: true, Finished: false, Visible: 0, NextShowAt: null as string | null, AwaitingButton: false};
const server = vi.hoisted(() => ({state: {} as unknown}));
vi.mock("next/link", () => ({default: ({href, children, ...rest}: {href: string; children: React.ReactNode}) => <a href={href} {...rest}>{children}</a>}));
vi.mock("@/api/manageChallenges", () => ({getModuleShowing: async () => server.state}));

beforeEach(() => {server.state = none;});
afterEach(cleanup);

const view = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><ModulesBar eventID="e" /></QueryClientProvider>);

it("warns when the running event shows no module and none is planned", async () => {
    view();
    expect((await screen.findByRole("alert")).textContent).toContain("Учасники не бачать жодного модуля");
});

it("says calmly when the first module shows", async () => {
    server.state = {...none, NextShowAt: "2026-12-22T12:30:00Z"};
    view();
    expect((await screen.findByRole("status")).textContent).toContain("Перший модуль зʼявиться");
});

it("says calmly that a module waits for the button", async () => {
    server.state = {...none, AwaitingButton: true};
    view();
    expect((await screen.findByRole("status")).textContent).toContain("чекають кнопки");
});

it.each([
    ["before the start", {...none, Started: false, Unscheduled: ["a"]}],
    ["a module is visible", {...none, Visible: 1}],
    ["finished", {...none, Finished: true}],
])("stays silent: %s", async (_name, state) => {
    server.state = state;
    const rendered = view();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(rendered.container.querySelector(".event-modules-bar")).toBeNull();
});
