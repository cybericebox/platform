// @vitest-environment jsdom
import {afterEach, expect, it, vi} from "vitest";
import {cleanup, renderHook, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {ReactNode} from "react";

const api = vi.hoisted(() => ({staff: false, join: 2, manager: false, access: vi.fn(async () => ({CanManage: true}))}));
vi.mock("@/api/clientAuth", async original => ({...await original<object>(), getCurrentUser: async () => ({ID: "u", Role: "user"}), getJoinStatus: async () => api.join, getParticipation: async () => ({Manager: api.manager})}));
vi.mock("@/api/participantEventInfo", () => ({getParticipantEventInfo: async () => ({EventID: "e", Staff: api.staff})}));
vi.mock("@/api/manage", () => ({getManageAccess: api.access}));
import {useManageAccess} from "./useManageAccess";

afterEach(() => { cleanup(); api.access.mockClear(); api.join = 2; api.manager = false; });
const open = () => renderHook(() => useManageAccess("e"), {wrapper: ({children}: {children: ReactNode}) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>});

it("never asks the manage API for an ordinary participant", async () => {
    api.staff = false;
    const view = open();
    await waitFor(() => expect(view.result.current.pending).toBe(false));
    expect(api.access).not.toHaveBeenCalled();
});

it("asks it for an organiser who plays in the organisers' team", async () => {
    api.staff = true;
    const view = open();
    await waitFor(() => expect(view.result.current.data).toEqual({CanManage: true}));
});

it("never asks it for somebody signed in who has not joined and holds no right", async () => {
    api.join = 0;
    const view = open();
    await waitFor(() => expect(view.result.current.denied).toBe(true));
    expect(view.result.current.pending).toBe(false);
    expect(api.access).not.toHaveBeenCalled();
});

it("asks it for a manager who has not joined", async () => {
    api.join = 0;
    api.manager = true;
    const view = open();
    await waitFor(() => expect(view.result.current.data).toEqual({CanManage: true}));
});
