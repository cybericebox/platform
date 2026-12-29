// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {BoardBlocking} from "@/api/participantChallenges";

vi.mock("@/api/participantEventForms", async importOriginal => ({...await importOriginal<typeof import("@/api/participantEventForms")>(), getPendingEventForms: () => Promise.resolve([])}));
vi.mock("@/api/navigationPages", () => ({getNavigationPages: () => Promise.resolve([{Slug: "rules", Title: "Правила", NavigationOrder: 1}, {Slug: "conduct", Title: "Кодекс", NavigationOrder: 2}])}));
const context = {event: {EventID: "e1"}, participantInfo: {AgreedPages: [] as {Slug: string; Title: string; AgreedAt: string}[]}};
vi.mock("@/components/event/ParticipantShell", () => ({useParticipantContext: () => context}));
const {BlockedPage} = await import("./BlockedPage");
afterEach(() => { cleanup(); context.participantInfo.AgreedPages = []; });

const form: BoardBlocking = {Kind: "form", ID: "00000000-0000-4000-8000-000000000001", Slug: "", Title: "Підтвердження особи", Blocks: ["challenge.view"]};
const rules: BoardBlocking = {Kind: "page", ID: "", Slug: "rules", Title: "Правила", Blocks: ["challenge.view"]};
const conduct: BoardBlocking = {...rules, Slug: "conduct", Title: "Кодекс"};
const mount = (items: BoardBlocking[]) => render(<QueryClientProvider client={new QueryClient()}><BlockedPage items={items} /></QueryClientProvider>);

describe("BlockedPage", () => {
    it("one page to agree with: a button to it, nothing agreed here", () => {
        mount([rules]);
        expect(screen.getByRole("heading", {name: "Завдання відкриються після вашої згоди."})).toBeTruthy();
        expect(screen.getByRole("link", {name: "Відкрити «Правила»"}).getAttribute("href")).toBe("/rules");
        expect(screen.queryByRole("button")).toBeNull();
    });
    it("several things to do: a row each with its state and link", () => {
        mount([form, rules, conduct]);
        expect(screen.getByRole("link", {name: "Правила"}).getAttribute("href")).toBe("/rules");
        expect(screen.getByRole("link", {name: "Кодекс"}).getAttribute("href")).toBe("/conduct");
        expect(screen.getAllByText("Не погоджено")).toHaveLength(2);
        expect(screen.getByText("Не заповнено")).toBeTruthy();
    });
    it("several left: the button under the list leads to the first of them in menu order", async () => {
        mount([conduct, rules]);
        await waitFor(() => expect(screen.getByRole("link", {name: "Відкрити «Правила»"}).getAttribute("href")).toBe("/rules"));
        expect(screen.queryByRole("link", {name: "Відкрити «Кодекс»"})).toBeNull();
    });
    it("an agreed page stays in the rows, marked, in menu order; the button leads to the one left", async () => {
        context.participantInfo.AgreedPages = [{Slug: "rules", Title: "Правила", AgreedAt: "2026-12-29T10:00:00Z"}];
        mount([conduct]);
        await waitFor(() => expect(screen.getAllByRole("listitem").map(row => row.textContent)).toEqual(["ПравилаПогоджено", "КодексНе погоджено"]));
        expect(screen.getByRole("link", {name: "Відкрити «Кодекс»"}).getAttribute("href")).toBe("/conduct");
    });
});
