// @vitest-environment jsdom
import {act, cleanup, render} from "@testing-library/react";
import {QueryClient, QueryClientProvider, useQuery} from "@tanstack/react-query";
import {afterEach, expect, it, vi} from "vitest";
import {liveScreenByLinkSchema, type LiveScreenByLink} from "@/api/manageLive";
import {usePartNamesAtTheirTime} from "./usePartNamesAtTheirTime";

const first = Date.parse("2026-10-16T10:00:00.000Z");
const opens = new Date(first + 30_000).toISOString();
const stageSchema = liveScreenByLinkSchema.shape.Stages;
const screenOf = (name: string, serverNow: number, next: string | null) => ({
    Stages: stageSchema.parse([{Number: 2, Name: name, OpensAt: opens, ClosesAt: opens}]), ServerNow: new Date(serverNow).toISOString(), NextChangeAt: next,
}) as unknown as LiveScreenByLink;

afterEach(() => { cleanup(); vi.useRealTimers(); });

function Screen({read}: {read: () => Promise<LiveScreenByLink>}) {
    const screen = useQuery({queryKey: ["screen"], queryFn: async () => screenOf("", first, opens), staleTime: Infinity});
    usePartNamesAtTheirTime({queryKey: ["screen"], screen: screen.data, readAt: screen.dataUpdatedAt, read, lostOn: () => false, onLost: () => undefined});
    return <p>{screen.data?.Stages[0].Name}</p>;
}

it("calls a part by its number until it opens, then names it without a reload", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(first);
    const read = vi.fn(async () => screenOf("Final", first + 30_020, null));
    const view = render(<QueryClientProvider client={new QueryClient()}><Screen read={read} /></QueryClientProvider>);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(view.container.textContent).toContain("2");
    expect(view.container.textContent).not.toContain("Final");
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(read).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(read).toHaveBeenCalledWith(opens, expect.anything());
    expect(view.container.textContent).toBe("Final");
});
