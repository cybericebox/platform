// @vitest-environment jsdom
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {HintsSwitch} from "./HintsSwitch";

const server = vi.hoisted(() => ({state: {WithHints: 3, Enabled: 0}, set: vi.fn()}));
vi.mock("@/api/manageChallenges", () => ({
    getEventHints: async () => server.state,
    setEventHints: async (_event: string, enabled: boolean) => {server.set(enabled); return {WithHints: 3, Enabled: enabled ? 3 : 0};},
}));

beforeEach(() => {
    server.state = {WithHints: 3, Enabled: 0};
    server.set.mockClear();
    HTMLDialogElement.prototype.showModal = function () {this.open = true;};
    HTMLDialogElement.prototype.close = function () {this.open = false;};
});
afterEach(cleanup);

const view = (running = false) => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
    <HintsSwitch eventID="e" running={running} canManage onSwitched={() => undefined} /></QueryClientProvider>);

it.each([
    [0, "Підказки вимкнено", false],
    [3, "Підказки увімкнено", true],
    [2, "Підказки увімкнено в 2 з 3", false],
])("says the state: %i of 3", async (enabled, text, checked) => {
    server.state = {WithHints: 3, Enabled: enabled};
    view();
    expect(await screen.findByText(text)).toBeTruthy();
    expect((screen.getByRole("switch") as HTMLInputElement).checked).toBe(checked);
});

it("switches everything with one press before the start", async () => {
    view();
    fireEvent.click(await screen.findByRole("switch"));
    expect(await screen.findByText("Підказки увімкнено")).toBeTruthy();
    await waitFor(() => expect(server.set).toHaveBeenCalledWith(true));
});

it("asks first while the event runs", async () => {
    view(true);
    fireEvent.click(await screen.findByRole("switch"));
    expect(server.set).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", {name: "Увімкнути"}));
    await waitFor(() => expect(server.set).toHaveBeenCalledWith(true));
});

it("is not there when no task has hints", async () => {
    server.state = {WithHints: 0, Enabled: 0};
    view();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(screen.queryByRole("switch")).toBeNull();
});
