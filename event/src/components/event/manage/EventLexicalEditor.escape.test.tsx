// @vitest-environment jsdom
import {afterEach, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {EventRichTextEditor} from "./EventLexicalEditor";
import {ManageDialog} from "./invites/ManageDialog";

afterEach(cleanup);

it("Esc in the link row closes the row, and only the next one the dialog", () => {
    const onOpenChange = vi.fn();
    render(<ManageDialog open onOpenChange={onOpenChange} title="dialog" footer={null}><EventRichTextEditor value={null} onChange={vi.fn()} variables={[]} values={{}} /></ManageDialog>);
    fireEvent.click(screen.getByRole("button", {name: "Посилання"}));
    fireEvent.keyDown(screen.getByRole("textbox", {name: "Адреса посилання"}), {key: "Escape"});
    expect(screen.queryByRole("textbox", {name: "Адреса посилання"})).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("dialog"), {key: "Escape"});
    expect(onOpenChange).toHaveBeenCalledWith(false);
});
