// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {afterEach, describe, expect, it, vi} from "vitest";
import {ModuleList} from "./ModuleList";
import {useModulePlanning} from "./modulePlanning";

const api = vi.hoisted(() => ({attachments: vi.fn(), order: vi.fn(), put: vi.fn()}));
vi.mock("@/api/manageChallenges", () => ({getEventExerciseAttachments: api.attachments, getEventExerciseOrder: api.order, putEventExerciseOrder: api.put, openEventExercise: vi.fn(), setModulesShowing: vi.fn()}));
vi.mock("@/api/manageStages", () => ({getManageStages: vi.fn().mockResolvedValue([])}));

afterEach(cleanup);

const moduleItem = (ID: string, ExerciseName: string, SortOrder: number) => ({ID, ExerciseName, SortOrder, Status: 0, OpenMode: 1, OpenedAt: null, ShownAt: null, StageID: null, After: [], CloseAt: null, CloseAfterSeconds: null, DetachedAt: null, SupersededAt: null, CreatedAt: "2026-01-01T00:00:00Z", Narrative: null});

function Page() {
    const planning = useModulePlanning({EventID: "e", StartTime: "2027-01-01T10:00:00Z", Status: 0} as never, true, new Set());
    return <ModuleList tasks={[]} shown={new Set()} filtered={false} emptyMessage="-" onReset={vi.fn()} onOpen={vi.fn()} planning={planning.modules} order={planning.order} />;
}

describe("the order of the modules on the task page", () => {
    it("lists them in their order and moves one from its menu with the version of the list", async () => {
        const items = [moduleItem("a", "Web", 1), moduleItem("b", "Crypto", 0)];
        api.attachments.mockResolvedValue(items);
        api.order.mockResolvedValue({Items: items, Version: "v1"});
        api.put.mockResolvedValue("v2");
        render(<QueryClientProvider client={new QueryClient()}><Page /></QueryClientProvider>);
        const names = () => screen.getAllByRole("listitem").map(item => item.querySelector(".event-modules__name")?.textContent);
        await waitFor(() => expect(names()).toEqual(["Crypto", "Web"]));
        expect(screen.getByRole("button", {name: "Перетягнути «Web»"})).toBeTruthy();
        // Not shown before the start: pressing the module opens nothing but its menu.
        fireEvent.click(screen.getByRole("button", {name: /^Web/}));
        expect((await screen.findByRole("menuitem", {name: "Переглянути завдання"})).getAttribute("href")).toBe("/manage/modules?module=a");
        expect(screen.queryByRole("menuitem", {name: "Нижче"})).toBeNull();
        fireEvent.click(await screen.findByRole("menuitem", {name: "Вище"}));
        await waitFor(() => expect(api.put).toHaveBeenCalledWith("e", ["a", "b"], "v1"));
        await waitFor(() => expect(names()).toEqual(["Web", "Crypto"]));
    });
});
