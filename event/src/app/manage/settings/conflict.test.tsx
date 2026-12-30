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
        api.config.mockResolvedValue({PreviewDescription: "", PreviewPicture: "", Theme: {Brand: "#211A52", Accent: "", Version: 1}});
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

describe("the general settings come whole", () => {
    it("draws neither a card nor the example until both reads are in", async () => {
        let answer: (value: unknown) => void = () => {};
        api.name.mockResolvedValue({Name: "Cup"});
        api.config.mockImplementation(() => new Promise(resolve => { answer = resolve; }));
        render(<QueryClientProvider client={new QueryClient()}><Page /></QueryClientProvider>);
        await waitFor(() => expect(api.name).toHaveBeenCalled());
        const drawn = () => [screen.queryByRole("textbox"), screen.queryByText(t("manage.settings.example"))];
        expect(drawn()).toEqual([null, null]);
        answer({PreviewDescription: "", PreviewPicture: "", Theme: {Brand: "#211A52", Accent: "", Version: 1}});
        expect(await screen.findByText(t("manage.settings.example"))).toBeTruthy();
        expect(screen.getByDisplayValue("Cup")).toBeTruthy();
    });
});

describe("a stored signature without words", () => {
    it("is no change: there is nothing to save", async () => {
        api.name.mockResolvedValue({Name: "Cup"});
        api.config.mockResolvedValue({PreviewDescription: "", PreviewPicture: "", Theme: {Brand: "#211A52", Accent: "", Version: 1}, FooterSignature: {root: {type: "root", version: 1, children: [{type: "paragraph", version: 1, children: []}]}}});
        render(<QueryClientProvider client={new QueryClient()}><Page /></QueryClientProvider>);
        await screen.findByDisplayValue("Cup");
        await screen.findByText(t("manage.appearance.footerLabel"));
        expect(screen.getByRole("button", {name: t("common.save")})).toHaveProperty("disabled", true);
    });
});
