// @vitest-environment jsdom
import {cleanup, renderHook, waitFor} from "@testing-library/react";
import {QueryClientProvider} from "@tanstack/react-query";
import type {ReactNode} from "react";
import {afterEach, expect, it, vi} from "vitest";
import {createQueryClient} from "@/utils/providers/queryProvider";

vi.mock("@/api/manageChallenges", () => ({getEventExerciseAttachments: async () => { throw new TypeError("Failed to fetch"); }, getEventTaskBoards: vi.fn()}));
import {useBoardSets} from "./useBoardSets";

afterEach(cleanup);

it("is failed, not loading, when the list of modules cannot be read", async () => {
    const client = createQueryClient();
    const {result} = renderHook(() => useBoardSets("e1"), {wrapper: ({children}: {children: ReactNode}) => <QueryClientProvider client={client}>{children}</QueryClientProvider>});
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.pending).toBe(false);
});
