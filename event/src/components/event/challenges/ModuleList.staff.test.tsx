// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {afterEach, describe, expect, it, vi} from "vitest";
import {ModuleList} from "./ModuleList";
import {TilesBoard} from "./ChallengeBoards";
import {TaskPage} from "./TaskPage";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

afterEach(cleanup);

describe("the list of modules for the organiser", () => {
    it("shows a module with nothing on the board yet, warns of no showing and opens its setup", () => {
        const setup = vi.fn();
        render(<ModuleList tasks={[]} shown={new Set()} filtered={false} emptyMessage="-" onReset={vi.fn()} onOpen={vi.fn()}
            planning={new Map([["a", {name: "Web", mark: "Показ не налаштовано", problem: true, menu: null, setup}]])} />);
        expect(screen.getByText("Web").closest("li")?.className).toContain("is-problem");
        fireEvent.click(screen.getByRole("button", {name: "Налаштувати показ"}));
        expect(setup).toHaveBeenCalledOnce();
    });

    it("says what a module holds instead of a progress the organiser does not have", () => {
        const question = {EventChallengeID: "q", Points: 100, Snapshot: {name: "One", answer: {type: "flag"}}};
        const tasks = [{key: "a", title: "Web", challenges: [question, {...question, EventChallengeID: "w", Points: 200}], solved: 0, total: 2, percent: 0, finished: false, lock: null, closesAt: null, over: false, coverURL: null, files: [], story: null}];
        render(<ModuleList staff tasks={tasks as never} shown={new Set(["q", "w"])} filtered={false} emptyMessage="-" onReset={vi.fn()} onOpen={vi.fn()} />);
        const row = screen.getByRole("listitem");
        expect(row.textContent).toContain("2 завдання300 балів");
        expect(row.textContent).not.toContain("Не розпочато");
        expect(row.querySelector(".event-modules__meter")).toBeNull();
    });
});

describe("the tiles, columns and an open module for the organiser", () => {
    const summary = (container: HTMLElement, selector: string) => container.querySelector(selector)?.textContent;

    it("heads a module of the board with what it holds, without progress", () => {
        const {container} = render(<TilesBoard staff sections={[{key: "a", name: "Web", visible: [], onIntro: null, lock: null, over: false, solved: 0, total: 2, infrastructure: false, points: 300, earned: 0}]}
            acceptedID={null} team onOpen={vi.fn()} emptyMessage="-" />);
        expect(summary(container, ".event-board__facts")).toBe("2 завдання300 балів");
        expect(container.querySelector(".event-board__meter")).toBeNull();
    });

    it("heads the open module the same way", () => {
        const question = (id: string) => ({EventChallengeID: id, Points: 100, Order: 0, Snapshot: {name: id, description: "", placeholders: [], answer: {type: "flag"}}, Files: [], Hints: []});
        const task = {key: "a", title: "Web", challenges: [question("q"), question("w")], solved: 0, total: 2, percent: 0, finished: false, lock: null, closesAt: null, over: false, coverURL: null, files: [], story: null};
        const {container} = render(<QueryClientProvider client={new QueryClient()}><TaskPage staff tasks={[task as never]} task={task as never} shown={new Set()} named stages={[]}
            modal={{eventID: "e", mode: "moderators", teamMode: true, finished: false, showDifficulty: false, showHints: false, onAccepted: vi.fn()} as never} onModule={vi.fn()} /></QueryClientProvider>);
        expect(summary(container, ".event-task__facts")).toBe("2 завдання200 балів");
        expect(container.querySelector(".event-task__meter")).toBeNull();
    });
});
