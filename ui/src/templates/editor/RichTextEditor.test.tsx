import {describe, it, expect, vi, afterEach} from "vitest";
import {render, cleanup, waitFor} from "@testing-library/react";
import {$getRoot, type LexicalEditor, type TextNode} from "lexical";
import {RichTextEditor} from "./RichTextEditor";
import {documentKey} from "./documentOrigin";

afterEach(cleanup);

// The shortest form a stored or platform-default body has: Lexical writes it back with more fields.
const stored = () => ({root: {type: "root", children: [{type: "paragraph", children: [{type: "text", text: "Вітаємо", format: 0}]}]}});

describe("RichTextEditor", () => {
    it("shows a stored document without reporting it as changed", async () => {
        const onChange = vi.fn();
        const view = render(<RichTextEditor value={stored()} onChange={onChange}/>);
        await waitFor(() => expect(view.container.textContent).toContain("Вітаємо"));
        view.rerender(<RichTextEditor value={stored()} onChange={onChange}/>);
        await new Promise(resolve => setTimeout(resolve, 50));
        expect(onChange).not.toHaveBeenCalled();
    });

    it("gives the stored document back when what was typed is taken back: nothing is left unsaved", async () => {
        const given = stored();
        const onChange = vi.fn();
        const view = render(<RichTextEditor value={given} onChange={onChange}/>);
        await waitFor(() => expect(view.container.textContent).toContain("Вітаємо"));
        const editor = (view.container.querySelector("[contenteditable]") as HTMLElement & {__lexicalEditor: LexicalEditor}).__lexicalEditor;
        const write = (text: string) => editor.update(() => {($getRoot().getFirstDescendant() as TextNode).setTextContent(text);}, {discrete: true});
        write("Вітаємо!");
        await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
        view.rerender(<RichTextEditor value={onChange.mock.lastCall![0]} onChange={onChange}/>);
        write("Вітаємо");
        await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
        expect(onChange.mock.lastCall![0]).toBe(given);
    });
});

describe("documentKey", () => {
    it("is the same for every writing of an empty document and ignores typing hints", () => {
        const paragraph = (extra: object, children: unknown[] = []) => ({root: {type: "root", children: [{type: "paragraph", children, ...extra}]}});
        expect(documentKey(null)).toBe(documentKey({root: {children: []}}));
        expect(documentKey(paragraph({textFormat: 1}))).toBe("");
        const text = [{type: "text", text: "a"}];
        expect(documentKey(paragraph({textFormat: 1}, text))).toBe(documentKey(paragraph({}, text)));
        expect(documentKey(paragraph({}, text))).not.toBe("");
    });
});
