// @vitest-environment jsdom
import {act, cleanup, render, screen} from "@testing-library/react";
import {useRef} from "react";
import {afterEach, describe, expect, it, vi} from "vitest";
import {forgetScrollPlaces, useScrollMemory} from "./useScrollMemory";

const route = vi.hoisted(() => ({pathname: "/a"}));
vi.mock("next/navigation", () => ({usePathname: () => route.pathname}));

function Frame({ready = true}: {ready?: boolean}) {
    const ref = useRef<HTMLDivElement>(null);
    useScrollMemory(ref);
    return ready ? <div ref={ref} data-testid="frame">{route.pathname}</div> : null;
}

afterEach(() => {cleanup(); forgetScrollPlaces(); route.pathname = "/a";});

describe("useScrollMemory", () => {
    it("starts a new page at the top and returns to the place on «back»", async () => {
        // the block appears after the first render, as in a shell that first asks for rights
        const view = render(<Frame ready={false} />);
        view.rerender(<Frame />);
        const node = screen.getByTestId("frame");
        node.scrollTop = 400;
        node.dispatchEvent(new Event("scroll"));
        route.pathname = "/b";
        view.rerender(<Frame />);
        expect(node.scrollTop).toBe(0);
        await act(async () => {window.dispatchEvent(new PopStateEvent("popstate"));});
        route.pathname = "/a";
        view.rerender(<Frame />);
        expect(node.scrollTop).toBe(400);
    });
});
