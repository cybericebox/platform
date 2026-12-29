// @vitest-environment jsdom
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {cleanup, renderHook, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {ReactNode} from "react";

const api = vi.hoisted(() => ({pages: vi.fn(), awaits: vi.fn(), see: true, started: true}));
vi.mock("@/api/navigationPages", () => ({getNavigationPages: () => api.pages()}));
vi.mock("./BlockingPageConfirm", () => ({pageAwaits: (_event: string, slug: string) => api.awaits(slug)}));
vi.mock("@/api/participantChallenges", () => ({getOwnBoard: async () => ({Blocking: []})}));
vi.mock("./challenges/labLifecycleCache", () => ({reconcileBoard: (_c: unknown, _m: string, _e: string, board: unknown) => board}));
vi.mock("./ParticipantShell", () => ({useParticipantContext: () => ({event: {}})}));
vi.mock("./useLiveSchedule", () => ({eventStarted: () => api.started}));
vi.mock("./participation/participationRules", () => ({useParticipation: () => ({data: {SeeTasks: {Allowed: api.see}}})}));
const {useAfterAgreement} = await import("./useAfterAgreement");

beforeEach(() => { api.see = true; api.started = true; api.pages.mockResolvedValue([{Slug: "rules", Title: "Правила"}, {Slug: "privacy", Title: "Дані"}]); api.awaits.mockResolvedValue(false); });
afterEach(cleanup);
const way = () => renderHook(() => useAfterAgreement("e", "rules", true), {wrapper: ({children}: {children: ReactNode}) => <QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>{children}</QueryClientProvider>});

it("leads to the next page that waits, by its name", async () => {
    api.awaits.mockResolvedValue({button: "", agreedText: "", align: "", agreedAt: null});
    const {result} = way();
    await waitFor(() => expect(result.current).toEqual({href: "/privacy", label: "Відкрити «Дані»"}));
});

it("leads to the tasks when nothing else waits and they are open to the person", async () => {
    const {result} = way();
    await waitFor(() => expect(result.current).toEqual({href: "/challenges", label: "Відкрити завдання"}));
});

it("offers nothing while the tasks are not open", async () => {
    api.started = false;
    const {result} = way();
    await waitFor(() => expect(api.awaits).toHaveBeenCalled());
    expect(result.current).toBeNull();
});
