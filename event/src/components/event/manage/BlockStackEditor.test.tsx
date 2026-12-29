// @vitest-environment jsdom
import {afterAll, afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {useState} from "react";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {ContentBlock, ContentDocument} from "@/types/eventContent";
import {t} from "@/i18n/t";
import {keyboardDrag, stackLayout} from "@/components/ui/sortableTestUtils";
import {BlockStackEditor} from "./BlockStackEditor";

vi.mock("@/api/clientAuth", () => ({
    getCurrentUser: vi.fn(async () => null),
    getJoinStatus: vi.fn(async () => 0),
    getInvitationInfo: vi.fn(async () => ({Status: 0, Invited: false})),
}));
vi.mock("@/api/manage", async original => ({...await original<typeof import("@/api/manage")>(),
    getManagePages: vi.fn(async () => []),
    getManageContent: vi.fn(async () => ({})),
    uploadManageBannerImage: vi.fn(),
}));

afterEach(cleanup);
let restoreLayout: () => void;
beforeAll(() => {restoreLayout = stackLayout();});
afterAll(() => restoreLayout());
// jsdom has no element scrolling; the preview scrolls to the selected block.
Element.prototype.scrollTo = () => {};

const first: ContentBlock = {id: "first", type: "section", label: "Перший", variant: "left"};
const second: ContentBlock = {id: "second", type: "section", label: "Другий", variant: "left"};
const third: ContentBlock = {id: "third", type: "section", label: "Третій", variant: "left"};
const fourth: ContentBlock = {id: "fourth", type: "section", label: "Четвертий", variant: "left"};

function Harness({validation = null, blocks = [first, second]}: {validation?: string | null; blocks?: ContentBlock[]}) {
    const [document, setDocument] = useState<ContentDocument>({blocks});
    return <QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}>
        <BlockStackEditor editorKey="e:landing" eventID="e" coverImage="" document={document} catalog={[]} values={{}} validation={validation} canEdit previewTitle="" onChange={update => setDocument(update)} />
    </QueryClientProvider>;
}

const block = (n: number) => screen.getByRole("region", {name: new RegExp(` ${n}$`)});
const name = (n: number) => block(n).querySelector<HTMLButtonElement>(".event-page-row__name")!;
// The block whose settings are shown.
const edited = () => document.querySelector("[data-editor-fields-id]")?.getAttribute("data-editor-fields-id");
const order = () => screen.getAllByRole("region").map(region => region.getAttribute("data-editor-block-id")).filter(Boolean);
const act = (n: number, item: string) => {
    fireEvent.keyDown(screen.getByRole("button", {name: t("manage.blocks.row.more", {n})}), {key: "Enter"});
    fireEvent.click(screen.getByRole("menuitem", {name: item}));
};

// jsdom has no modal dialogs.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event("close")); };

describe("the block list", () => {
    it("opens an obligatory page as the participant, and keeps a viewer picked by hand", () => {
        const client = new QueryClient();
        const editor = (button?: string) => <QueryClientProvider client={client}><BlockStackEditor editorKey="e:p" eventID="e" coverImage="" document={{blocks: [first]}} catalog={[]} values={{}} validation={null} canEdit previewTitle="" confirmButton={button} onChange={() => undefined} /></QueryClientProvider>;
        const viewer = () => screen.getByLabelText(t("manage.blocks.preview.viewer"));
        const {rerender} = render(editor());
        // Who looks at the page is chosen only in «Перегляд».
        expect(screen.queryByLabelText(t("manage.blocks.preview.viewer"))).toBeNull();
        fireEvent.click(screen.getByRole("button", {name: t("manage.blocks.mode.preview")}));
        // A page is met as the participant has it, under its title.
        expect(viewer().textContent).toContain(t("manage.editor.preview.participant"));
        expect(document.querySelector(".event-organiser-page")).toBeTruthy();
        rerender(editor("Приймаю"));
        expect(viewer().textContent).toContain(t("manage.editor.preview.participant"));
        expect(screen.getByText("Приймаю")).toBeTruthy();
        fireEvent.keyDown(viewer(), {key: "Enter"});
        fireEvent.click(screen.getByRole("menuitemradio", {name: t("manage.editor.preview.guest")}));
        expect(screen.queryByText("Приймаю")).toBeNull();
        rerender(editor("Приймаю все"));
        expect(viewer().textContent).toContain(t("manage.editor.preview.guest"));
    });
    it("writes a text in the page: a press opens it, Escape leaves what was typed", () => {
        const {container} = render(<Harness />);
        const page = () => container.querySelector(".event-manage-content__preview-window")!;
        expect(page().querySelector("[contenteditable=true]")).toBeNull();
        fireEvent.click(page().querySelector(".ib-block__title")!);
        const field = screen.getByRole("textbox", {name: t("manage.blocks.write.label")});
        field.textContent = "Інший";
        fireEvent.input(field);
        expect(field.textContent).toBe("Інший");
        fireEvent.keyDown(window, {key: "Escape"});
        expect(page().querySelector("[contenteditable=true]")).toBeNull();
        expect(page().querySelector(".ib-block__title")!.textContent).toBe("Інший");
    });
    it("shows the settings of the first block, then of the chosen one", () => {
        render(<Harness />);
        expect(edited()).toBe("first");
        fireEvent.click(name(2));
        expect(edited()).toBe("second");
        expect(name(2).getAttribute("aria-pressed")).toBe("true");
        expect(name(1).getAttribute("aria-pressed")).toBe("false");
    });

    it("leads a row with the drag handle and keeps the actions behind one button", () => {
        render(<Harness />);
        const handle = screen.getByRole("button", {name: t("manage.blocks.drag.aria", {n: 1})});
        expect(block(1).firstElementChild?.contains(handle)).toBe(true);
        expect(block(1).lastElementChild?.contains(screen.getByRole("button", {name: t("manage.blocks.row.more", {n: 1})}))).toBe(true);
    });

    it("keeps the choice when a block moves, and chooses the copy of a duplicated one", () => {
        render(<Harness />);
        act(1, t("manage.blocks.move.down"));
        expect(order()).toEqual(["second", "first"]);
        fireEvent.click(name(2));
        act(2, t("manage.blocks.duplicate"));
        expect(order()).toHaveLength(3);
        expect(edited()).toBe(order()[2]);
    });

    it("chooses a neighbour when the chosen block is deleted", () => {
        render(<Harness />);
        fireEvent.click(name(2));
        act(2, t("manage.blocks.delete.tooltip"));
        expect(order()).toEqual(["first"]);
        expect(edited()).toBe("first");
    });

    it("chooses a newly added block", () => {
        render(<Harness />);
        fireEvent.click(screen.getByRole("button", {name: t("manage.blocks.stack.add")}));
        fireEvent.click(screen.getByRole("option", {name: t("manage.blocks.type.divider")}));
        fireEvent.click(screen.getByRole("button", {name: t("manage.blocks.picker.add")}));
        expect(edited()).toBe(order()[2]);
        expect(screen.queryByRole("listbox")).toBeNull();
    });
    it("keeps the chosen block while the pointer goes over the others", () => {
        render(<Harness />);
        fireEvent.click(screen.getByRole("button", {name: t("manage.blocks.stack.add")}));
        const name = () => screen.getByRole("heading", {level: 3}).textContent;
        const divider = screen.getByRole("option", {name: t("manage.blocks.type.divider")});
        const before = name();
        fireEvent.mouseMove(divider);
        fireEvent.mouseOver(divider);
        expect(name()).toBe(before);
        fireEvent.click(divider);
        expect(name()).toBe(t("manage.blocks.type.divider"));
    });
    it("shows the chosen block, moves with the arrows and adds it on Enter", () => {
        render(<Harness />);
        fireEvent.click(screen.getByRole("button", {name: t("manage.blocks.stack.add")}));
        const search = screen.getByRole("searchbox", {name: t("manage.blocks.picker.search")});
        const name = () => screen.getByRole("heading", {level: 3}).textContent;
        fireEvent.change(search, {target: {value: t("manage.blocks.type.facts")}});
        expect(name()).toBe(t("manage.blocks.type.facts"));
        expect(screen.getByRole("img", {name: t("manage.blocks.picker.preview")}).textContent).toContain(t("manage.blocks.sample.facts"));
        fireEvent.change(search, {target: {value: ""}});
        const first = name();
        fireEvent.keyDown(search, {key: "ArrowDown"});
        expect(name()).not.toBe(first);
        fireEvent.keyDown(search, {key: "Enter"});
        expect(edited()).toBe(order()[2]);
    });

    it("moves a block several positions in one drag, to the last and the first place", async () => {
        render(<Harness blocks={[first, second, third, fourth]} />);
        await keyboardDrag(screen.getByRole("button", {name: t("manage.blocks.drag.aria", {n: 1})}), 3);
        expect(order()).toEqual(["second", "third", "fourth", "first"]);
        await keyboardDrag(screen.getByRole("button", {name: t("manage.blocks.drag.aria", {n: 3})}), -2);
        expect(order()).toEqual(["fourth", "second", "third", "first"]);
        await keyboardDrag(screen.getByRole("button", {name: t("manage.blocks.drag.aria", {n: 2})}), 2, "cancel");
        expect(order()).toEqual(["fourth", "second", "third", "first"]);
    });

    it("chooses the block that gets a validation error and marks its row", () => {
        const {rerender} = render(<Harness />);
        rerender(<Harness validation={t("manage.validation.block", {index: 2, message: t("manage.validation.sectionLabel")})} />);
        expect(edited()).toBe("second");
        expect(block(2).className).toContain("is-invalid");
        // Under the block the message stands alone: a whole sentence, without the number.
        const sentence = t("manage.validation.sectionLabel").replace(/^./, first => first.toLocaleUpperCase("uk"));
        expect(screen.getAllByText(sentence).length).toBeGreaterThan(0);
        // The author may leave it; the outline stays as the indicator.
        fireEvent.click(name(1));
        expect(edited()).toBe("first");
        expect(block(2).className).toContain("is-invalid");
    });
});
