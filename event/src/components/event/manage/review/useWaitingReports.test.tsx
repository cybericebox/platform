// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, renderHook, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {ReactNode} from "react";

const api = vi.hoisted(() => ({access: vi.fn(), reports: vi.fn()}));
vi.mock("@/api/manageAnalytics", async original => ({...(await original() as object), getAnalyticsAccess: () => api.access()}));
vi.mock("@/api/manageFairplay", async original => ({...(await original() as object), getReportsPage: () => api.reports()}));

import {useWaitingReports} from "./useWaitingReports";

afterEach(() => {cleanup(); api.access.mockReset(); api.reports.mockReset();});

const wrapper = ({children}: {children: ReactNode}) => <QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>{children}</QueryClientProvider>;

describe("useWaitingReports with the keys of the event", () => {
    it("counts for whoever holds the key of fair play, a juror too, without asking the analytics", async () => {
        api.reports.mockResolvedValue({Items: [{}, {}], Total: 130});
        const {result} = renderHook(() => useWaitingReports("e1", {keys: ["event.read", "event.stats.sensitive.read"]}), {wrapper});
        await waitFor(() => expect(result.current.total).toBe(130));
        expect(api.access).not.toHaveBeenCalled();
    });
    it("sends nothing without the key", async () => {
        const {result} = renderHook(() => useWaitingReports("e1", {keys: ["event.read"]}), {wrapper});
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(result.current).toEqual({items: [], total: 0});
        expect(api.reports).not.toHaveBeenCalled();
        expect(api.access).not.toHaveBeenCalled();
    });
});
