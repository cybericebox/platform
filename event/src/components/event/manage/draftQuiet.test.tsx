// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {afterEach, expect, it, vi} from "vitest";
import {leaveOwners} from "@/utils/leaveGuards";
import {ManualDraftProvider, useDraftDirty, useSessionDraftState} from "./manualDraft";

vi.mock("next/navigation", () => ({usePathname: () => "/manage/attempts", useRouter: () => ({push: vi.fn(), replace: vi.fn()})}));

function Panel() {
    const [text, setText] = useSessionDraftState("panel-text", "", {open: true});
    useDraftDirty("panel-text", text !== "");
    return <input aria-label="text" value={text} onChange={event => setText(event.target.value)} />;
}
const page = (open: boolean) => <ManualDraftProvider userID="u" eventID="e">{open && <Panel />}</ManualDraftProvider>;

afterEach(() => {cleanup(); sessionStorage.clear();});

it("a closed panel keeps its text for the next opening and no longer warns", () => {
    const view = render(page(true));
    fireEvent.change(screen.getByLabelText("text"), {target: {value: "x"}});
    expect(leaveOwners()).toEqual([{page: "/manage/attempts", block: "panel-text"}]);
    view.rerender(page(false));
    expect(leaveOwners()).toEqual([]);
    view.rerender(page(true));
    expect((screen.getByLabelText("text") as HTMLInputElement).value).toBe("x");
});
