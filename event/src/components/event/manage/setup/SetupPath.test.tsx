// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {buildSetupSteps, summarizeSetup, type SetupStep} from "./setupModel";

const state = vi.hoisted(() => ({status: "published", steps: [] as SetupStep[], keys: undefined as string[] | undefined, canManage: true}));
vi.mock("next/navigation", () => ({usePathname: () => "/manage/setup", useRouter: () => ({replace: vi.fn()})}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e", Participation: 1, LogoURL: ""}, canManage: state.canManage, keys: state.keys})}));
vi.mock("@/components/event/manage/PageLine", () => ({PageName: ({children}: {children: React.ReactNode}) => <h1>{children}</h1>}));
vi.mock("@/api/manage", async original => ({...await original<object>(), getManageConfig: async () => ({InfrastructureAllowed: false, ScoreboardVisibility: 0}), getManageLifecycle: async () => ({Status: state.status, StartAt: null})}));
vi.mock("@/api/clientAuth", async original => ({...await original<object>(), getCurrentUser: async () => ({Role: "user"})}));
vi.mock("../analytics/useAnalyticsAccess", () => ({useAnalyticsAccess: () => ({data: {Sections: true, Sensitive: true}})}));
vi.mock("./useSetup", () => ({useSetup: () => ({steps: state.steps, summary: summarizeSetup(state.steps)})}));

import {SetupPath} from "./SetupPath";

const steps = (participation: number | null, scheduled: boolean) => buildSetupSteps({
    config: {Participation: participation, Registration: 0, MaxTeamSize: 4, InfrastructureAllowed: false, ScoreboardVisibility: 0, PreviewDescription: "", PreviewPicture: ""} as never,
    lifecycle: {Status: "not_published", Configured: scheduled, StartAt: null, FinishAt: null, PublishHeld: false, PublishMissing: []} as never,
});
const open = () => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><SetupPath /></QueryClientProvider>);
const card = (name: string) => screen.getByRole("heading", {name}).closest("li")!;

describe("«Підготовка»", () => {
    afterEach(() => { cleanup(); state.status = "published"; state.keys = undefined; state.canManage = true; });

    it("counts the obligatory steps only and leads to the next one", async () => {
        state.steps = steps(null, false);
        open();
        expect(await screen.findByRole("heading", {name: "Залишилось 3 обовʼязкові кроки"})).toBeTruthy();
        expect(screen.getByText("0 з 3 обовʼязкових")).toBeTruthy();
        expect(screen.getByRole("link", {name: "Вибрати формат"}).getAttribute("href")).toBe("/manage/participation");
        expect(card("Формат участі").className).toContain("is-required");
        expect(card("Опис і картинка").className).toContain("is-optional");
        expect(within(card("Розклад")).getByRole("link", {name: "Зробити"}).getAttribute("href")).toBe("/manage/schedule");
        expect(screen.getByRole("heading", {name: "Демонстрація"})).toBeTruthy();
    });

    it("shows the state without a link for a section the viewer has no right to", async () => {
        state.canManage = false;
        state.keys = ["event.settings.read"];
        state.steps = [...steps(1, true), {id: "staff", stage: "participation", status: "advised", href: "/manage/staff", detail: "staffAlone"}];
        open();
        await screen.findByRole("heading", {name: "Команда організаторів"});
        expect(within(card("Команда організаторів")).queryByRole("link")).toBeNull();
        expect(within(card("Формат участі")).getByRole("link", {name: "Переглянути"})).toBeTruthy();
    });

    it("offers to view, not to do, with the right to view only", async () => {
        state.canManage = false;
        state.keys = ["event.settings.read", "event.tasks.list"];
        state.steps = steps(null, false);
        open();
        await screen.findByRole("heading", {name: "Залишилось 3 обовʼязкові кроки"});
        expect(screen.queryByRole("link", {name: "Вибрати формат"})).toBeNull();
        expect(within(card("Розклад")).getByRole("link", {name: "Переглянути"}).getAttribute("href")).toBe("/manage/schedule");
        expect(screen.queryByRole("link", {name: /Зробити|Налаштувати|Змінити/})).toBeNull();
    });

    it("has what remains after the event, and nothing to do", async () => {
        state.status = "finished";
        state.steps = steps(null, false);
        open();
        expect(await screen.findByRole("heading", {name: "Захід завершено: готувати вже нічого"})).toBeTruthy();
        expect(screen.getByRole("heading", {name: "Після заходу"})).toBeTruthy();
        expect(screen.getByRole("link", {name: "До головної"}).getAttribute("href")).toBe("/manage");
        expect(screen.queryByRole("link", {name: "Зробити"})).toBeNull();
        // Nothing warns any more: no amber card, no progress.
        expect(document.querySelector(".is-required")).toBeNull();
        expect(screen.queryByRole("progressbar")).toBeNull();
        expect(within(card("Формат участі")).getByRole("link", {name: "Переглянути"})).toBeTruthy();
        // A copy is made in the platform panel: no link for who does not work there.
        expect(within(card("Копія заходу")).queryByRole("link")).toBeNull();
    });
});
