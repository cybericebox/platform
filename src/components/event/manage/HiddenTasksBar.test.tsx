// @vitest-environment jsdom
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {HiddenTasksBar} from "./HiddenTasksBar";

const server = vi.hoisted(() => ({state: {Total: 3, Hidden: 2, Intended: false, Finished: false}, show: vi.fn(), intend: vi.fn()}));
vi.mock("next/link", () => ({default: ({href, children, ...rest}: {href: string; children: React.ReactNode}) => <a href={href} {...rest}>{children}</a>}));
vi.mock("@/api/manageChallenges", () => ({
    getHiddenTasks: async () => server.state,
    showHiddenTasks: async () => {server.show(); return {...server.state, Hidden: 0};},
    intendHiddenTasks: async () => {server.intend(); return {...server.state, Intended: true};},
}));

beforeEach(() => {
    server.state = {Total: 3, Hidden: 2, Intended: false, Finished: false};
    server.show.mockClear();
    server.intend.mockClear();
    HTMLDialogElement.prototype.showModal = function () {this.open = true;};
    HTMLDialogElement.prototype.close = function () {this.open = false;};
});
afterEach(cleanup);

const view = (canManage = true) => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><HiddenTasksBar eventID="e" canManage={canManage} /></QueryClientProvider>);

it("shows the hidden tasks after a confirmation, and goes away", async () => {
    view();
    expect(await screen.findByText("Приховано завдань: 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", {name: "Показати всі"}));
    expect(server.show).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", {name: "Показати всі"}).at(-1)!);
    await waitFor(() => expect(screen.queryByText("Приховано завдань: 2")).toBeNull());
    expect(server.show).toHaveBeenCalledTimes(1);
});

it("goes away at once when the hidden tasks are intended", async () => {
    view();
    fireEvent.click(await screen.findByRole("button", {name: "Так і задумано"}));
    await waitFor(() => expect(screen.queryByText("Приховано завдань: 2")).toBeNull());
    expect(server.intend).toHaveBeenCalledTimes(1);
});

it.each([
    ["nothing hidden", {Total: 3, Hidden: 0, Intended: false, Finished: false}],
    ["intended", {Total: 3, Hidden: 2, Intended: true, Finished: false}],
    ["finished", {Total: 3, Hidden: 2, Intended: false, Finished: true}],
])("stays silent: %s", async (_name, state) => {
    server.state = state;
    const rendered = view();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(rendered.container.querySelector(".event-hidden-tasks")).toBeNull();
});

it("warns about an event with no tasks, and offers a viewer no buttons", async () => {
    server.state = {Total: 0, Hidden: 0, Intended: false, Finished: false};
    view(false);
    expect(await screen.findByText("У заході ще немає завдань")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
});
