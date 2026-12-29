// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import ManageLandingPage from "./page";

const api = vi.hoisted(() => ({get: vi.fn(), put: vi.fn(), publish: vi.fn(), unpublish: vi.fn()}));
vi.mock("@/api/manage", async original => ({
    ...await original() as object,
    getManageContent: api.get, getManageContentVariables: async () => [],
    putManageLanding: api.put, publishManageLanding: api.publish, unpublishManageLanding: api.unpublish,
}));
const running = vi.hoisted(() => ({on: false}));
// 0: registration is closed, so the main page may be taken from guests.
const visit = vi.hoisted(() => ({registration: 0}));
vi.mock("@/components/event/manage/tasksClosing", () => ({eventRunning: () => running.on}));
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1", Name: "Cup", Status: 1, Registration: visit.registration, PreviewPicture: ""}, canManage: true})}));
vi.mock("@/components/event/manage/PageLine", () => ({PageAction: ({children}: {children: React.ReactNode}) => <>{children}</>, PageTabs: ({children}: {children: React.ReactNode}) => <>{children}</>, PageName: () => null}));
vi.mock("@/components/event/manage/BlockStackEditor", () => ({BlockStackEditor: () => null}));
vi.mock("@/components/event/manage/validatePageBlocks", () => ({validateLanding: () => null}));

const document = {blocks: [{id: "b1", type: "divider"}]};
const content = (patch: object) => ({Landing: {blocks: []}, LandingDraft: null, Variables: {}, ...patch});

function renderPage() {
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><ManageLandingPage/></QueryClientProvider>);
}
const toggle = () => screen.findByRole("switch", {name: "Показувати гостям"});

beforeEach(() => {for (const call of Object.values(api)) call.mockReset();});
afterEach(cleanup);

describe("the main page switch", () => {
    it("is off while there is no page, and publishes the draft when switched on, before the server answers", async () => {
        api.get.mockResolvedValue(content({LandingDraft: document}));
        api.put.mockImplementation(() => new Promise(() => undefined));
        renderPage();
        const control = await toggle();
        expect((control as HTMLInputElement).checked).toBe(false);
        expect(screen.queryByRole("button", {name: "Опублікувати"})).toBeNull();
        fireEvent.click(control);
        await waitFor(() => expect((control as HTMLInputElement).checked).toBe(true));
        expect((control as HTMLInputElement).disabled).toBe(false);
        await waitFor(() => expect(api.put).toHaveBeenCalled());
    });

    it("takes the page off the site, and comes back when the server refuses", async () => {
        api.get.mockResolvedValue(content({Landing: document}));
        api.unpublish.mockRejectedValue(new Error("down"));
        renderPage();
        const control = await toggle();
        fireEvent.click(control);
        await waitFor(() => expect(api.unpublish).toHaveBeenCalledWith("e1"));
        await waitFor(() => expect((control as HTMLInputElement).checked).toBe(true));
    });

    it("asks before taking the page away while the event runs", async () => {
        HTMLDialogElement.prototype.showModal = function () {this.setAttribute("open", "");};
        HTMLDialogElement.prototype.close = function () {this.removeAttribute("open");};
        running.on = true;
        api.get.mockResolvedValue(content({Landing: document}));
        api.unpublish.mockResolvedValue(undefined);
        renderPage();
        fireEvent.click(await toggle());
        expect(api.unpublish).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", {name: "Прибрати"}));
        await waitFor(() => expect(api.unpublish).toHaveBeenCalledWith("e1"));
        running.on = false;
    });

    it("writes the text against the version it was read with, then publishes what it wrote", async () => {
        api.get.mockResolvedValue({...content({LandingDraft: document}), Version: '"5"'});
        api.put.mockResolvedValue('"6"');
        renderPage();
        fireEvent.click(await toggle());
        await waitFor(() => expect(api.publish).toHaveBeenCalledWith("e1", '"6"'));
        expect(api.put).toHaveBeenCalledWith("e1", document, '"5"');
    });

    it("says why a public event keeps its page, and promises nothing", async () => {
        visit.registration = 2;
        running.on = true;
        api.get.mockResolvedValue(content({Landing: document}));
        renderPage();
        const control = await toggle();
        fireEvent.click(control);
        expect(screen.queryByRole("button", {name: "Прибрати"})).toBeNull();
        expect(api.unpublish).not.toHaveBeenCalled();
        expect((control as HTMLInputElement).checked).toBe(true);
        visit.registration = 0;
        running.on = false;
    });

    it("does not show a page with no blocks", async () => {
        api.get.mockResolvedValue(content({}));
        renderPage();
        const control = await toggle();
        fireEvent.click(control);
        expect((control as HTMLInputElement).checked).toBe(false);
        expect(api.put).not.toHaveBeenCalled();
    });
});
