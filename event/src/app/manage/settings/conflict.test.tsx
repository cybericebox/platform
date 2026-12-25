// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {ManageApiError} from "@/api/manage";
import {t} from "@/i18n/t";

const api = vi.hoisted(() => ({put: vi.fn(), name: vi.fn(), config: vi.fn(), conflict: vi.fn()}));
vi.mock("@/api/manage", async original => ({...await original<typeof import("@/api/manage")>(), getManageName: api.name, getManageConfig: api.config, putManageGeneral: api.put}));
vi.mock("@/components/ui/toastApiError", () => ({toastConflict: api.conflict, toastFailure: vi.fn()}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1"}, canManage: true})}));
vi.mock("@/components/event/manage/BrandDraftField", () => ({BrandDraftField: () => null, useBrandDraft: () => ({dirty: false, uploading: false, expired: false, change: {Action: "keep"}, saved: () => {}})}));

const {default: Page} = await import("./page");

afterEach(cleanup);

describe("a foreign change of the general settings", () => {
    it("keeps the typed text and loads the current values only when asked", async () => {
        api.name.mockResolvedValue({Name: "Cup"});
        api.config.mockResolvedValue({PreviewDescription: "", PreviewPicture: ""});
        api.put.mockRejectedValue(new ManageApiError(409, 41103));
        render(<QueryClientProvider client={new QueryClient()}><Page /></QueryClientProvider>);
        const name = await screen.findByDisplayValue("Cup") as HTMLInputElement;
        fireEvent.change(name, {target: {value: "My cup"}});
        fireEvent.submit(name.closest("form")!);
        await waitFor(() => expect(api.conflict).toHaveBeenCalledWith(t("manage.settings.conflict"), expect.any(Function)));
        expect(name.value).toBe("My cup");

        api.name.mockResolvedValue({Name: "Their cup"});
        api.conflict.mock.calls[0][1]();
        await waitFor(() => expect((screen.getByRole("textbox", {name: new RegExp(t("manage.settings.name"))}) as HTMLInputElement).value).toBe("Their cup"));
    });
});
