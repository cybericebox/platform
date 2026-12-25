// @vitest-environment jsdom
import {cleanup, render, screen} from "@testing-library/react";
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
    it.each([["event-current-user"], ["event-management-access", "1"]])("leaves a failed %s alone when a header mounts over it", async (...queryKey) => {
        const read = vi.fn<() => Promise<string>>().mockRejectedValue(new Error("403"));
        render(<QueryClientProvider client={createQueryClient()}><Screen queryKey={queryKey} read={read} /></QueryClientProvider>);
        expect(await screen.findByText("refused")).toBeTruthy();
        await new Promise(resolve => setTimeout(resolve, 50));
        expect(screen.getByText("refused")).toBeTruthy();
        expect(read).toHaveBeenCalledOnce();
    });
});
