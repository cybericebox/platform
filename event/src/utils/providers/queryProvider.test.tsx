// @vitest-environment jsdom
import {act, cleanup, fireEvent, render, screen} from "@testing-library/react";
import {QueryClientProvider, useQuery} from "@tanstack/react-query";
import {afterEach, describe, expect, it, vi} from "vitest";

import {createQueryClient} from "./queryProvider";

afterEach(cleanup);

// A screen that waits for its read, and a header over its failure that reads the same thing.
function Header({queryKey, read}: {queryKey: string[]; read: () => Promise<string>}) {
    useQuery({queryKey, queryFn: read});
    return <header />;
}

function Screen({queryKey, read}: {queryKey: string[]; read: () => Promise<string>}) {
    const query = useQuery({queryKey, queryFn: read});
    if (query.isPending) return <p>loading</p>;
    return <><Header queryKey={queryKey} read={read} />{query.isError && <p>refused</p>}</>;
}

describe("createQueryClient", () => {
    it.each([["event-current-user"], ["event-management-access", "1"], ["event-management-lifecycle", "1"], ["event-management-stages", "1"]])("leaves a failed %s alone when a header mounts over it", async (...queryKey) => {
        const read = vi.fn<() => Promise<string>>().mockRejectedValue(new Error("403"));
        render(<QueryClientProvider client={createQueryClient()}><Screen queryKey={queryKey} read={read} /></QueryClientProvider>);
        expect(await screen.findByText("refused")).toBeTruthy();
        await new Promise(resolve => setTimeout(resolve, 50));
        expect(screen.getByText("refused")).toBeTruthy();
        expect(read).toHaveBeenCalledOnce();
    });
});

// The cache tells its observers on the next turn.
const tick = () => new Promise(resolve => setTimeout(resolve, 5));

function Block({read}: {read: () => Promise<string>}) {
    const query = useQuery({queryKey: ["block"], queryFn: read});
    if (query.isPending) return <p>loading</p>;
    return query.isError ? <button onClick={() => void query.refetch()}>again</button> : <p>{query.data}</p>;
}

describe("a failed read", () => {
    const mount = () => {
        const client = createQueryClient();
        let answer: (value: string) => void = () => {}, refuse: (error: Error) => void = () => {};
        const read = vi.fn(() => new Promise<string>((resolve, reject) => { answer = resolve; refuse = reject; }));
        render(<QueryClientProvider client={client}><Block read={read} /></QueryClientProvider>);
        return {client, read, answer: (value: string) => act(async () => answer(value)), refuse: () => act(async () => { refuse(new Error("hung")); await tick(); })};
    };

    it("keeps its error while the site asks again by itself, and gives way to the data", async () => {
        const block = mount();
        await block.refuse();
        for (let round = 0; round < 2; round++) {
            await act(async () => { void block.client.refetchQueries({queryKey: ["block"]}); await tick(); });
            expect(screen.getByRole("button", {name: "again"})).toBeTruthy();
            expect(screen.queryByText("loading")).toBeNull();
            await block.refuse();
        }
        await act(async () => { void block.client.invalidateQueries({queryKey: ["block"]}); await tick(); });
        expect(screen.queryByText("loading")).toBeNull();
        await block.answer("data");
        expect(await screen.findByText("data")).toBeTruthy();
        expect(block.read).toHaveBeenCalledTimes(4);
    });

    it("shows the loader when the person asks again", async () => {
        const block = mount();
        await block.refuse();
        await act(async () => { fireEvent.click(screen.getByRole("button", {name: "again"})); await tick(); });
        expect(screen.getByText("loading")).toBeTruthy();
    });
});
