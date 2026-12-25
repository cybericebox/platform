// @vitest-environment jsdom
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {act, cleanup, renderHook} from "@testing-library/react";
import type {ReactNode} from "react";
import {afterEach, expect, it, vi} from "vitest";
import {useAccountKey} from "./useAccountKey";

vi.mock("@/api/clientAuth", () => ({getCurrentUser: vi.fn()}));
afterEach(cleanup);

it("changes only when another account takes the tab over", async () => {
    const client = new QueryClient();
    const {result} = renderHook(useAccountKey, {wrapper: ({children}: {children: ReactNode}) => <QueryClientProvider client={client}>{children}</QueryClientProvider>});
    const signIn = (ID: string) => act(async () => { client.setQueryData(["event-current-user"], {ID}); await new Promise(resolve => setTimeout(resolve)); });
    expect(result.current).toBe(0);
    await signIn("first");
    expect(result.current).toBe(0);
    await signIn("second");
    expect(result.current).toBe(1);
});
