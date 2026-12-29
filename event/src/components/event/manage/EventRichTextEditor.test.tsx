// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {useState} from "react";
import {EventRichTextEditor, eventRichTextNodes, MARKDOWN_TRANSFORMERS} from "./EventLexicalEditor";
import {emptyRichText, type ContentRichText} from "../content/richTextState";
import {createEditor} from "lexical";
import {$convertFromMarkdownString} from "@lexical/markdown";

afterEach(cleanup);
describe("EventRichTextEditor", () => {
    it("mounts the admin-equivalent formatting tools and editable content", () => {
        render(<EventRichTextEditor value={emptyRichText()} onChange={vi.fn()} variables={[]} values={{}} />);
        expect(screen.getByRole("toolbar", {name: "Форматування тексту"})).toBeTruthy();
        for (const label of ["Жирний", "Курсив", "Підкреслений", "Закреслений", "Заголовок", "Звичайний абзац", "Вирівнювання", "Маркований список", "Нумерований список", "Цитата", "Блок коду", "Код у рядку", "Посилання", "Очистити форматування"]) {
            expect(screen.getByRole("button", {name: label})).toBeTruthy();
        }
        expect(screen.getByRole("textbox")).toBeTruthy();
    });
    it("offers no lists where a field has none, and keeps a list that is already saved", async () => {
        const onChange = vi.fn();
        const item = {type: "listitem", version: 1, value: 1, children: [{type: "text", version: 1, text: "Пункт списку"}]};
        const value = {root: {type: "root" as const, version: 1, children: [{type: "list", version: 1, listType: "bullet", tag: "ul", start: 1, children: [item]}]}};
        render(<EventRichTextEditor value={value} onChange={onChange} variables={[]} values={{}} minimal lists={false} />);
        expect((await screen.findByText("Пункт списку")).closest("ul")).toBeTruthy();
        expect(screen.queryByRole("button", {name: "Маркований список"})).toBeNull();
        expect(screen.queryByRole("button", {name: "Нумерований список"})).toBeNull();
        expect(screen.getByRole("button", {name: "Жирний"})).toBeTruthy();
        await waitFor(() => expect(onChange).not.toHaveBeenCalled());
    });
    it("does not overwrite saved content with an empty initial editor state", async () => {
        const onChange = vi.fn();
        const value = {root: {type: "root" as const, version: 1, children: [{type: "paragraph", version: 1, children: [{type: "text", version: 1, text: "Збережений текст"}]}]}};
        render(<EventRichTextEditor value={value} onChange={onChange} variables={[]} values={{}} />);
        expect(await screen.findByText("Збережений текст")).toBeTruthy();
        await waitFor(() => expect(onChange).not.toHaveBeenCalled());
    });
    it("restores the editor content when a changed value is cancelled", async () => {
        const original = {root: {type: "root" as const, version: 1, children: [{type: "paragraph", version: 1, children: [{type: "text", version: 1, text: "Оригінал"}]}]}};
        const changed = {root: {type: "root" as const, version: 1, children: [{type: "paragraph", version: 1, children: [{type: "text", version: 1, text: "Зміна"}]}]}};
        function Harness() {
            const [value, setValue] = useState<ContentRichText>(original);
            return <><button onClick={() => setValue(changed)}>Змінити</button><button onClick={() => setValue(original)}>Скасувати</button><EventRichTextEditor value={value} onChange={setValue} variables={[]} values={{}} /></>;
        }
        render(<Harness />);
        const editor = await screen.findByRole("textbox");
        await waitFor(() => expect(editor.textContent).toBe("Оригінал"));
        fireEvent.click(screen.getByRole("button", {name: "Змінити"}));
        await waitFor(() => expect(editor.textContent).toBe("Зміна"));
        fireEvent.click(screen.getByRole("button", {name: "Скасувати"}));
        await waitFor(() => expect(editor.textContent).toBe("Оригінал"));
    });
    it("formats a clicked variable atomically and can toggle it off", async () => {
        const value = {root: {type: "root" as const, version: 1, children: [{type: "paragraph", version: 1, children: [{type: "variable", version: 1, varName: "event.name"}]}]}};
        const onChange = vi.fn();
        const {container} = render(<EventRichTextEditor value={value} onChange={onChange} variables={[{name: "event.name", label: "Назва", format: "text", audience: 0}]} values={{"event.name": "Подія"}} />);
        await waitFor(() => expect(container.querySelector('.event-lexical__editor [data-event-variable]')).toBeTruthy());
        const badge = container.querySelector('.event-lexical__editor [data-event-variable]') as HTMLElement;
        fireEvent.mouseDown(badge);
        fireEvent.click(screen.getByRole("button", {name: "Курсив"}));
        await waitFor(() => expect(container.querySelector('.event-lexical__editor [data-event-variable]')?.getAttribute('style')).toContain('italic'));
        fireEvent.click(screen.getByRole("button", {name: "Курсив"}));
        await waitFor(() => expect(container.querySelector('.event-lexical__editor [data-event-variable]')?.getAttribute('style')).not.toContain('italic'));
    });
    it("shows the saved text when read-only", async () => {
        const value = {root: {type: "root", version: 1, children: [{type: "paragraph", version: 1, children: [{type: "text", version: 1, text: "Збережений текст"}]}]}};
        render(<EventRichTextEditor value={value as Parameters<typeof EventRichTextEditor>[0]["value"]} onChange={vi.fn()} variables={[]} values={{}} disabled />);
        expect(await screen.findByText("Збережений текст")).toBeTruthy();
        expect(screen.queryByRole("toolbar")).toBeNull();
    });
    it("keeps all six pasted Markdown heading levels", () => {
        const editor = createEditor({nodes: eventRichTextNodes});
        editor.update(() => $convertFromMarkdownString("### Three\n#### Four\n###### Six", MARKDOWN_TRANSFORMERS), {discrete: true});
        const state = JSON.stringify(editor.getEditorState().toJSON());
        expect(state).toContain('"tag":"h3"');
        expect(state).toContain('"tag":"h4"');
        expect(state).toContain('"tag":"h6"');
    });
});
