// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {BoardBlocking} from "@/api/participantChallenges";

const api = vi.hoisted(() => ({pending: vi.fn()}));
vi.mock("@/api/participantEventForms", async importOriginal => ({...await importOriginal<typeof import("@/api/participantEventForms")>(), getPendingEventForms: () => api.pending()}));
vi.mock("@/components/event/ParticipantShell", () => ({useParticipantContext: () => ({event: {EventID: "e1"}})}));
vi.mock("@/utils/features", () => ({EVENT_FORMS_ENABLED: true}));
const {BlockedLines} = await import("./BlockedPage");
afterEach(() => { cleanup(); api.pending.mockReset(); });

const ID = "00000000-0000-4000-8000-000000000001";
const form: BoardBlocking = {Kind: "form", ID, Slug: "", Title: "Підтвердження особи", Blocks: ["challenge.view"]};
const page: BoardBlocking = {Kind: "page", ID: "", Slug: "rules", Title: "Правила", Blocks: ["challenge.view"]};
const mount = (items: BoardBlocking[]) => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><BlockedLines items={items} /></QueryClientProvider>);

describe("BlockedLines", () => {
    it("a form is to be filled in, a page to be confirmed", async () => {
        api.pending.mockResolvedValue([{Form: {ID}, State: "pending"}]);
        mount([form, page]);
        expect(await screen.findByText(/Спершу заповніть:/)).toBeTruthy();
        expect(screen.getByText(/Спершу підтвердьте:/)).toBeTruthy();
        expect(screen.getByRole("link", {name: "Підтвердження особи"}).getAttribute("href")).toBe(`/forms?form=${ID}`);
    });
    it("a form already sent waits for the check", async () => {
        api.pending.mockResolvedValue([{Form: {ID}, State: "submitted"}]);
        mount([form]);
        expect(await screen.findByText(/Відповідь на перевірці:/)).toBeTruthy();
    });
});
