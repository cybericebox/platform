// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, renderHook} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {ReactNode} from "react";

const api = vi.hoisted(() => ({board: vi.fn(() => new Promise(() => {}))}));
vi.mock("@/api/participantChallenges", async importOriginal => ({...await importOriginal<typeof import("@/api/participantChallenges")>(), getOwnBoard: api.board}));
const context = {event: {EventID: "e1"}, participantInfo: {Blocking: [] as unknown[]}};
vi.mock("@/components/event/ParticipantShell", () => ({useParticipantContext: () => context}));
const {useOwnProgress} = await import("../participation/useOwnProgress");
const {useTasksGate} = await import("../useTasksGate");
const {useParticipationStats} = await import("../participation/useParticipationStats");

afterEach(() => { cleanup(); api.board.mockClear(); });
const wrapper = ({children}: {children: ReactNode}) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
const rules = {Kind: "page", ID: "", Slug: "rules", Title: "Правила", Blocks: ["challenge.view"]};

describe("nothing of closed tasks is asked for", () => {
    it("no board request while something holds them", () => {
        context.participantInfo.Blocking = [rules];
        const {result} = renderHook(() => { useOwnProgress("e1", true); return useTasksGate("e1"); }, {wrapper});
        expect(result.current.open).toBe(false);
        expect(api.board).not.toHaveBeenCalled();
    });
    it("nor the own solves of the results, and the block has nothing rather than a loader", () => {
        context.participantInfo.Blocking = [rules];
        const fetch = vi.fn(() => new Promise<Response>(() => {}));
        vi.stubGlobal("fetch", fetch);
        const {result} = renderHook(() => useParticipationStats("e1", {preview: false, enabled: true}), {wrapper});
        expect(result.current.state).toBe("empty");
        expect(fetch).not.toHaveBeenCalled();
        vi.unstubAllGlobals();
    });
    it("asks once they are open", () => {
        context.participantInfo.Blocking = [];
        renderHook(() => useOwnProgress("e1", true), {wrapper});
        expect(api.board).toHaveBeenCalledTimes(1);
    });
});
