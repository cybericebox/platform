// @vitest-environment jsdom
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import {useWrongMark, WrongMarkDialog, WrongMarkSign} from "./taskWrongMark";

const api = vi.hoisted(() => ({marks: vi.fn(), mark: vi.fn(), unmark: vi.fn()}));
vi.mock("@/api/manageChallenges", async original => ({...(await original() as object), listTaskWrongMarks: api.marks, markTaskWrong: api.mark, unmarkTaskWrong: api.unmark}));

afterEach(() => {cleanup(); vi.clearAllMocks();});
beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {this.setAttribute("open", "");};
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {this.removeAttribute("open");};
});

const stored = {ChallengeID: "c", Comment: "wrong file", MarkedAt: ""};
function Row({onClose}: {onClose?: () => void}) {
    const {mark, unmark} = useWrongMark("e", "a", "c");
    return <>
        {mark && <WrongMarkSign comment={mark.Comment} />}
        <button type="button" onClick={() => void unmark()}>unmark</button>
        {onClose && <WrongMarkDialog eventID="e" attachmentID="a" challengeID="c" name="SQL" onClose={onClose} />}
    </>;
}
const mount = (onClose?: () => void) => render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><Row onClose={onClose} /></QueryClientProvider>);

describe("the «wrong task» mark", () => {
    it("asks for a comment, then shows the sign with it", async () => {
        api.marks.mockResolvedValue([]);
        api.mark.mockResolvedValue(stored);
        const onClose = vi.fn();
        mount(onClose);
        fireEvent.click(screen.getByRole("button", {name: "Позначити"}));
        expect(screen.getByRole("alert").textContent).toContain("Напишіть, що не так");
        expect(api.mark).not.toHaveBeenCalled();
        fireEvent.change(screen.getByLabelText("Що не так із завданням"), {target: {value: " wrong file "}});
        fireEvent.click(screen.getByRole("button", {name: "Позначити"}));
        await waitFor(() => expect(api.mark).toHaveBeenCalledWith("e", "a", "c", "wrong file"));
        await waitFor(() => expect(onClose).toHaveBeenCalled());
        expect(screen.getByRole("img", {name: "Неправильне: wrong file"})).toBeTruthy();
    });

    it("takes the mark off at once and brings it back when the server refuses", async () => {
        api.marks.mockResolvedValue([stored]);
        let refuse: (reason: Error) => void = () => undefined;
        api.unmark.mockReturnValue(new Promise((_, reject) => {refuse = reject;}));
        mount();
        await screen.findByRole("img");
        fireEvent.click(screen.getByRole("button", {name: "unmark"}));
        await waitFor(() => expect(screen.queryByRole("img")).toBeNull());
        refuse(new Error("no"));
        await screen.findByRole("img");
    });
});
