// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render} from "@testing-library/react";
import {useLayoutEffect, type ReactNode} from "react";
import {DialogModal} from "@/components/event/DialogModal";
import {ConfirmDialog} from "./ConfirmDialog";

// jsdom has no top-layer dialog.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute("open"); };

afterEach(cleanup);

// Looks at the page in the commit that puts the content there. A dialog opened only afterwards (a passive effect)
// leaves a moment where its text is found but its buttons are not: tests failed by chance in that moment.
function openInTheCommit(dialog: ReactNode): boolean | undefined {
    const seen = vi.fn();
    function Probe() {
        useLayoutEffect(() => {seen(document.querySelector("dialog")?.open);}, []);
        return null;
    }
    render(<>{dialog}<Probe /></>);
    return seen.mock.calls[0][0];
}

describe("a dialog opens in the same commit as its content", () => {
    it("ConfirmDialog", () => {
        expect(openInTheCommit(<ConfirmDialog open title="Delete?" confirmLabel="Delete" busyLabel="Deleting" onCancel={vi.fn()} onConfirm={vi.fn()} />)).toBe(true);
    });

    it("DialogModal", () => {
        expect(openInTheCommit(<DialogModal open title="Teams" onClose={vi.fn()}>content</DialogModal>)).toBe(true);
    });
});
