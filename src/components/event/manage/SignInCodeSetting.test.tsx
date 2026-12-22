// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {afterEach, expect, it, vi} from "vitest";

const api = vi.hoisted(() => ({get: vi.fn(), put: vi.fn()}));
vi.mock("@/api/entryCode", () => ({getManageSignInCode: () => api.get(), putManageSignInCode: (_: string, enabled: boolean) => api.put(enabled)}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1"}, canManage: true})}));
vi.mock("@/components/event/EventBrandLogo", () => ({EventBrandLogo: () => null}));

import {SignInCodeSetting} from "./SignInCodeSetting";

afterEach(() => {cleanup(); vi.clearAllMocks();});

it("shows the choice at once, stays enabled while saving and goes back on a refusal", async () => {
    api.get.mockResolvedValue(false);
    let refuse: (error: Error) => void = () => {};
    api.put.mockImplementation(() => new Promise((_, reject) => {refuse = reject;}));
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><SignInCodeSetting /></QueryClientProvider>);
    const toggle = await screen.findByRole("switch", {name: "Вхід за кодом"}) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.checked).toBe(true));
    expect(toggle.disabled).toBe(false);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith(true));
    refuse(new Error("no"));
    await waitFor(() => expect(toggle.checked).toBe(false));
});
