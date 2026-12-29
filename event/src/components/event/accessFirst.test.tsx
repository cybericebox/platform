// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, renderHook, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {ReactNode} from "react";

const api = vi.hoisted(() => ({user: null as null | {Role: string}, staff: false, status: 2, asked: vi.fn(async () => ({CanManage: true}))}));
vi.mock("@/api/clientAuth", () => ({getCurrentUser: async () => api.user, getJoinStatus: async () => api.status}));
vi.mock("@/api/participantEventInfo", () => ({getParticipantEventInfo: async () => ({Staff: api.staff})}));
vi.mock("@/api/manage", () => ({getManageAccess: api.asked}));
const {useManageAccess} = await import("./useManageAccess");
afterEach(() => { cleanup(); api.asked.mockClear(); });

const view = () => {
    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    return renderHook(() => useManageAccess("e1"), {wrapper: ({children}: {children: ReactNode}) => <QueryClientProvider client={client}>{children}</QueryClientProvider>}).result;
};

describe("access first: the manage API is not asked where the answer is known", () => {
    it("a guest", async () => {
        api.user = null;
        const result = view();
        await waitFor(() => expect(result.current.signedOut).toBe(true));
        expect(api.asked).not.toHaveBeenCalled();
    });
    it("an applicant who waits", async () => {
        api.user = {Role: "user"};
        api.status = 1;
        const result = view();
        await waitFor(() => expect(result.current.denied).toBe(true));
        expect(api.asked).not.toHaveBeenCalled();
        api.status = 2;
    });
    it("a participant who is no staff", async () => {
        api.user = {Role: "user"};
        const result = view();
        await waitFor(() => expect(result.current.denied).toBe(true));
        expect(result.current.pending).toBe(false);
        expect(api.asked).not.toHaveBeenCalled();
    });
});
