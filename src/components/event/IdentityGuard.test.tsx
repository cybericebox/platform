// @vitest-environment jsdom
import {act, cleanup, render, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider, useQuery} from "@tanstack/react-query";
import {afterEach, describe, expect, it, vi} from "vitest";
import {IdentityGuard} from "./IdentityGuard";

const router = vi.hoisted(() => ({refresh: vi.fn()}));
vi.mock("next/navigation", () => ({useRouter: () => router, usePathname: () => "/"}));

const world = {user: "a" as string | null, join: 2, secret: "a's answers"};

function Page() {
    useQuery({queryKey: ["event-current-user"], queryFn: async () => world.user ? {ID: world.user} : null});
    useQuery({queryKey: ["event-join-status", "e"], queryFn: async () => world.join});
    const own = useQuery({queryKey: ["event-own-answers", "e"], queryFn: async () => world.secret});
    return <p>{own.data}</p>;
}

async function open() {
    const client = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: 60_000}}});
    // read for a page that is not on screen any more
    client.setQueryData(["event-team-members", "e"], "a's team");
    const view = render(<QueryClientProvider client={client}><IdentityGuard /><Page /></QueryClientProvider>);
    await waitFor(() => expect(view.container.textContent).toBe("a's answers"));
    return {client, view};
}
const reread = async (client: QueryClient, key: string) => {
    await act(async () => {await client.invalidateQueries({queryKey: [key]});});
};

afterEach(() => {
    cleanup();
    router.refresh.mockClear();
    Object.assign(world, {user: "a", join: 2, secret: "a's answers"});
});

describe("IdentityGuard", () => {
    it.each([["another account", "b"], ["no account", null]])("forgets what was read once %s is signed in", async (_, user) => {
        const {client, view} = await open();
        Object.assign(world, {user, secret: "nothing of a"});
        await reread(client, "event-current-user");
        await waitFor(() => expect(view.container.textContent).toBe("nothing of a"));
        expect(client.getQueryData(["event-team-members", "e"])).toBeUndefined();
        expect(router.refresh).toHaveBeenCalled();
    });

    it("forgets it when the participation is taken away", async () => {
        const {client, view} = await open();
        Object.assign(world, {join: 3, secret: "refused"});
        await reread(client, "event-join-status");
        await waitFor(() => expect(view.container.textContent).toBe("refused"));
        expect(client.getQueryData(["event-team-members", "e"])).toBeUndefined();
    });

    it("keeps it while the same person reads again", async () => {
        const {client} = await open();
        await reread(client, "event-current-user");
        expect(client.getQueryData(["event-team-members", "e"])).toBe("a's team");
        expect(router.refresh).not.toHaveBeenCalled();
    });

    it("asks who is here after a refusal, and on a return to the tab", async () => {
        vi.useFakeTimers({toFake: ["Date"]});
        const {client, view} = await open();
        Object.assign(world, {user: "b", secret: "b's answers"});
        await act(async () => {
            await client.fetchQuery({queryKey: ["event-x"], queryFn: () => Promise.reject(Object.assign(new Error("no"), {status: 401}))}).catch(() => {});
        });
        await waitFor(() => expect(view.container.textContent).toBe("b's answers"));
        Object.assign(world, {user: "c", secret: "c's answers"});
        vi.setSystemTime(Date.now() + 11_000);
        await act(async () => {window.dispatchEvent(new Event("focus"));});
        await act(async () => {});
        await waitFor(() => expect(view.container.textContent).toBe("c's answers"));
        vi.useRealTimers();
    });
});
