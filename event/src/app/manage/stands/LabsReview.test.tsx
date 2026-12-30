// @vitest-environment jsdom
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import ManageLabsPage from "./page";

const state = vi.hoisted(() => ({canManage: true, vpn: vi.fn(), putSettings: vi.fn()}));
const BLUE = "11111111-1111-4111-8111-111111111111";
const MODS = "33333333-3333-4333-8333-333333333333";
const stand = (TeamID: string, TeamName: string, Moderators = false) => ({TeamID, TeamName, Moderators, Status: "ready", Reason: "", UpdatedAt: null, Generation: 0, Labs: []});
vi.mock("@/components/event/manage/ManagerShell", () => ({useManager: () => ({event: {EventID: "e1", Tag: "e1"}, canManage: state.canManage})}));
vi.mock("@/components/event/manage/StandDetailDialog", () => ({StandDetails: () => null}));
vi.mock("@/api/manageLabs", async original => ({
    ...await original() as object,
    getManageLabs: async () => ({
        InfrastructureAllowed: true, LaboratoriesAvailable: true, TeardownDelayMinutes: 30, DeployAt: null, TeardownAt: null, ChallengesOpened: true,
        Summary: {Total: 2, NotDeployed: 0, Creating: 0, Ready: 2, Failed: 0, Removed: 0}, Items: [stand(BLUE, "Blue Team"), stand(MODS, "", true)],
    }),
    getModeratorVPNConfig: (...args: unknown[]) => state.vpn(...args),
    putManageLabsSettings: (...args: unknown[]) => state.putSettings(...args),
}));
beforeEach(() => {state.canManage = true; state.vpn.mockReset();});
afterEach(cleanup);

function renderPage() {
    render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><ManageLabsPage /></QueryClientProvider>);
}

const rows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);
const menuOf = (row: HTMLElement) => fireEvent.keyDown(within(row).getByRole("button", {name: /Дії/}), {key: "ArrowDown"});
const headMenu = () => fireEvent.keyDown(screen.getByRole("button", {name: "Інші дії"}), {key: "ArrowDown"});

it("puts the moderators' stand first in the table, named as theirs and not counted", async () => {
    renderPage();
    await screen.findByText("Blue Team");
    expect(rows()).toHaveLength(2);
    expect(rows()[0].textContent).toContain("Стенд організаторів");
    expect(rows()[1].textContent).toContain("Blue Team");
    expect(screen.getByText(/Усього/).textContent).toContain("1");
    menuOf(rows()[0]);
    expect(screen.getByRole("menuitem", {name: "Завдання"})).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("menu"), {key: "Escape"});
    headMenu();
    expect(screen.getByRole("menuitem", {name: "VPN-конфіг"})).toBeTruthy();
});

it("shows what the VPN download is doing", async () => {
    state.vpn.mockReturnValueOnce(new Promise(() => {}));
    renderPage();
    await screen.findByText("Blue Team");
    headMenu();
    fireEvent.click(screen.getByRole("menuitem", {name: "VPN-конфіг"}));
    const busy = await screen.findByRole("button", {name: /Готуємо VPN-конфіг…/}) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
});

it("lets a read-only viewer open a stand's details", async () => {
    state.canManage = false;
    renderPage();
    await screen.findByText("Blue Team");
    menuOf(rows()[0]);
    expect(screen.getByRole("menuitem", {name: "Деталі"})).toBeTruthy();
    expect(screen.queryByRole("menuitem", {name: "Завдання"})).toBeNull();
    expect(screen.queryByRole("menuitem", {name: /Перестворити/})).toBeNull();
    fireEvent.keyDown(screen.getByRole("menu"), {key: "Escape"});
    headMenu();
    expect(screen.queryByRole("menuitem", {name: "VPN-конфіг"})).toBeNull();
});

it("saves the removal delay by itself on leaving the field, with no save button", async () => {
    state.putSettings.mockReset().mockImplementation(() => new Promise(() => undefined));
    renderPage();
    await screen.findByText("Blue Team");
    headMenu();
    fireEvent.click(screen.getByRole("menuitem", {name: "Розклад стендів"}));
    const field = screen.getByRole("spinbutton");
    fireEvent.change(field, {target: {value: "45"}});
    expect(state.putSettings).not.toHaveBeenCalled();
    fireEvent.blur(field);
    await waitFor(() => expect(state.putSettings).toHaveBeenCalledWith("e1", {TeardownDelayMinutes: 45}));
    expect(screen.queryByRole("button", {name: "Зберегти"})).toBeNull();
});
