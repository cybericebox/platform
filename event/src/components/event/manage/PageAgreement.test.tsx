// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {PageAgreement} from "./PageAgreement";
import {useGateWords} from "./useGateWords";
import {ManageApiError} from "@/api/manage";
import {closedBlocks} from "./pageGate";

const api = vi.hoisted(() => ({get: vi.fn(), put: vi.fn(), people: vi.fn()}));
vi.mock("@/api/managePageGates", async original => ({...await original() as object, getPageGate: api.get, putPageGate: api.put, getPageGatePeople: api.people}));

const gate = (Blocks: string[]) => ({Blocks, Version: 1, Confirmed: 1, Waived: 0, Total: 6});
function Host(props: {empty?: boolean; onWrite?: () => void}) {
    const words = useGateWords("e1", "p1", true);
    return <PageAgreement eventID="e1" pageID="p1" words={words} canManage {...props} />;
}
const open = (props: {empty?: boolean; onWrite?: () => void} = {}) => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><Host {...props} /></QueryClientProvider>);

beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {this.setAttribute("open", "");};
    HTMLDialogElement.prototype.close = function () {this.removeAttribute("open");};
for (const call of Object.values(api)) call.mockReset();});
afterEach(cleanup);

describe("a page's agreement", () => {
    it("closes the tasks only and keeps the blocks of other kinds", () => {
        expect(closedBlocks(["team.manage", "challenge.submit", "lab.access"])).toEqual(["team.manage", "challenge.view"]);
    });

    it("is one switch with no choice; on says what is closed before the server answers", async () => {
        api.get.mockResolvedValue(gate([]));
        api.put.mockImplementation(() => new Promise(() => undefined));
        open();
        const control = await screen.findByRole("switch", {name: "Обовʼязкова: треба погодитися"});
        expect(screen.queryByRole("button", {name: /Погодилися/})).toBeNull();
        fireEvent.click(control);
        expect(await screen.findByText("Доки учасник не погодиться, завдання закриті.")).toBeTruthy();
        expect(screen.queryByRole("radio")).toBeNull();
        await waitFor(() => expect(api.put).toHaveBeenCalledWith("e1", "p1", ["challenge.view"]));
    });

    it("opens the people and asks again only after a confirmation", async () => {
        api.get.mockResolvedValue(gate(["challenge.view"]));
        api.people.mockResolvedValue({Items: [{UserID: "u1", Name: "Олена", TeamName: "Коти", State: "waiting", At: null}], NextCursor: null});
        api.put.mockResolvedValue(gate(["challenge.view"]));
        open();
        fireEvent.click(await screen.findByRole("button", {name: "Погодилися 1 з 6"}));
        const dialog = await screen.findByRole("dialog", {name: "Хто погодився"});
        expect(await within(dialog).findByText("Олена")).toBeTruthy();
        expect(within(dialog).getByText("Ще ні")).toBeTruthy();
        fireEvent.click(within(dialog).getAllByRole("button", {name: "Закрити"}).at(-1)!);
        fireEvent.keyDown(screen.getByRole("button", {name: "Дії зі згодою"}), {key: "ArrowDown"});
        fireEvent.click(await screen.findByRole("menuitem", {name: "Запитати знову"}));
        expect(api.put).not.toHaveBeenCalled();
        const confirm = screen.getByRole("alertdialog", {name: "Запитати згоду знову?", hidden: true});
        fireEvent.click(within(confirm).getByRole("button", {name: "Запитати знову", hidden: true}));
        await waitFor(() => expect(api.put).toHaveBeenCalledWith("e1", "p1", ["challenge.view"], true));
    });
});

it("saves the place of the button by «Зберегти», and «Скасувати» gives it up", async () => {
    api.get.mockResolvedValue({...gate(["challenge.view"]), AgreeText: "", AgreeAlign: "left"});
    api.put.mockImplementation(() => new Promise(() => undefined));
    open();
    const right = await screen.findByRole("button", {name: "Праворуч"});
    expect(screen.queryByRole("button", {name: "Зберегти"})).toBeNull();
    fireEvent.click(right);
    expect(right.getAttribute("aria-pressed")).toBe("true");
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", {name: "Скасувати"}));
    expect(right.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(right);
    fireEvent.click(screen.getByRole("button", {name: "Зберегти"}));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("e1", "p1", ["challenge.view"], false, undefined, "right", undefined));
});

it("says that an empty page has nothing to agree with and leads to writing it", async () => {
    api.get.mockResolvedValue(gate(["challenge.view"]));
    const write = vi.fn();
    open({empty: true, onWrite: write});
    fireEvent.click(await screen.findByRole("button", {name: "Написати текст"}));
    expect(write).toHaveBeenCalled();
});

it("saves the button's words by «Зберегти» and says beside the field when they are refused", async () => {
    api.get.mockResolvedValue({...gate(["challenge.view"]), AgreeText: ""});
    api.put.mockRejectedValue(new ManageApiError(400));
    open();
    const field = await screen.findByRole("textbox", {name: /Текст кнопки/}) as HTMLInputElement;
    expect(field.placeholder).toBe("Погоджуюсь");
    expect(field.maxLength).toBe(40);
    fireEvent.change(field, {target: {value: "Приймаю правила"}});
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.blur(field);
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", {name: "Зберегти"}));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("e1", "p1", ["challenge.view"], false, "Приймаю правила", undefined, undefined));
    expect((await screen.findByRole("alert")).textContent).toContain("До 40 символів");
    expect(field.value).toBe("Приймаю правила");
});
