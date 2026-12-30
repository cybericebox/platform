// @vitest-environment jsdom
import {afterEach, describe, expect, it} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {bigTaskSchema, challengeSchema, type OwnChallenge} from "@/api/participantChallenges";
import {buildBigTasks} from "./bigTaskModel";
import {INTRO, placeAddress, readable, readPlace} from "./boardAddress";
import {Board} from "./ChallengesBoard";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const question = (n: number, module: number): OwnChallenge => challengeSchema.parse({ID: uuid(900 + n), EventChallengeID: uuid(n), EventExerciseID: uuid(module), Snapshot: {name: `Питання ${n}`, difficulty: "easy"}, Readiness: 2, SolvedAt: null, Points: 50, Order: n, ModuleName: ""});
const bigTasks = [701, 702].map(n => bigTaskSchema.parse({ID: uuid(n), Name: n === 701 ? "Нічна зміна" : "Архів", State: "open"}));
const challenges = [question(1, 701), question(2, 701), question(3, 702)];
const tasks = buildBigTasks(challenges, bigTasks);
const board = () => render(<QueryClientProvider client={new QueryClient()}><Board bigTasks={bigTasks} eventID="e" mode="participant" challenges={challenges} teamMode finished={false} showDifficulty showHints onRefresh={() => {}} /></QueryClientProvider>);
const go = (url: string) => window.history.replaceState(null, "", url);

afterEach(() => { cleanup(); go("/"); window.sessionStorage.clear(); });

describe("the address of a place on «Tasks»", () => {
    it("reads a name in Latin letters and the end of the id", () => {
        go("/challenges?status=open");
        expect(readable("Нічна зміна №2")).toBe("nichna-zmina-no2");
        expect(placeAddress(tasks, uuid(701), uuid(2))).toBe("/challenges/nichna-zmina-00000701/pytannia-2-00000002?status=open");
        expect(placeAddress(tasks, uuid(701), INTRO)).toBe("/challenges/nichna-zmina-00000701/legend?status=open");
        expect(placeAddress(tasks, null, null)).toBe("/challenges?status=open");
    });
    it("finds by the end of the id, so a renamed module keeps its links", () => {
        go("/challenges/old-name-00000701/whatever-00000002");
        expect(readPlace(tasks, true)).toEqual({module: uuid(701), q: uuid(2), unknown: false});
    });
    it("an address of the old form is the ordinary list", () => {
        go(`/challenges?task=${uuid(701)}&q=${uuid(2)}`);
        expect(readPlace(tasks, true)).toEqual({module: null, q: null, unknown: false});
        board();
        expect(window.location.pathname).toBe("/challenges");
        expect(document.querySelector(".event-task")).toBeNull();
    });
    it("a module or a task the board does not have is «not found», without its name", () => {
        go("/challenges/secret-module-00000999");
        board();
        expect(screen.getByText("Сторінку не знайдено або доступ обмежено")).toBeTruthy();
        expect(document.body.textContent).not.toContain("secret");
    });
    it("«back» walks the tasks that were looked at and the arrow leads to the list", async () => {
        go("/challenges");
        board();
        fireEvent.click(screen.getByRole("button", {name: /Нічна зміна/}));
        fireEvent.click(screen.getAllByRole("button", {name: /Питання 1/})[0]);
        fireEvent.click(screen.getAllByRole("button", {name: /Питання 2/})[0]);
        window.history.back();
        await waitFor(() => expect(screen.getByRole("heading", {level: 2, name: "Питання 1"})).toBeTruthy());
        fireEvent.click(screen.getByRole("button", {name: "Завдання"}));
        await waitFor(() => expect(window.location.pathname).toBe("/challenges"));
        expect(document.querySelector(".event-task")).toBeNull();
    });
});
