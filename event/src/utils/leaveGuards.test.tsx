// @vitest-environment jsdom
import {cleanup, render} from "@testing-library/react";
import {afterEach, expect, it, vi} from "vitest";
import {ManualDraftProvider, useUnsavedGuard} from "@/components/event/manage/manualDraft";
import {leaveOwners, leaveWarningsKey} from "./leaveGuards";

vi.mock("next/navigation", () => ({usePathname: () => "/manage/teams", useRouter: () => ({push: vi.fn(), replace: vi.fn()})}));

function Field({dirty}: {dirty: boolean}) {
    useUnsavedGuard("team-panel", dirty);
    return null;
}
const page = (dirty: boolean) => <ManualDraftProvider userID="u" eventID="e"><Field dirty={dirty} /></ManualDraftProvider>;
const leave = () => {const event = new Event("beforeunload", {cancelable: true}); window.dispatchEvent(event); return event.defaultPrevented;};

afterEach(() => {cleanup(); localStorage.clear(); sessionStorage.clear();});

it("names the page and the block that make the browser ask, and no value", () => {
    const view = render(page(true));
    expect(leaveOwners()).toEqual([{page: "/manage/teams", block: "team-panel"}]);
    expect(leave()).toBe(true);
    const noted = JSON.parse(localStorage.getItem(leaveWarningsKey)!);
    expect(noted.at(-1).owners).toEqual([{page: "/manage/teams", block: "team-panel"}]);
    view.rerender(page(false));
    expect(leaveOwners()).toEqual([]);
    expect(leave()).toBe(false);
});
