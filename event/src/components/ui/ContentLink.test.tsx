// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {afterEach, describe, expect, it, vi} from "vitest";
import {ContentLink} from "./ContentLink";

const router = vi.hoisted(() => ({push: vi.fn(), prefetch: vi.fn(), mounted: true}));
// as Next does: useRouter throws where no app router is mounted
vi.mock("next/navigation", () => ({useRouter: () => {
    if (!router.mounted) throw new Error("invariant expected app router to be mounted");
    return router;
}}));
const show = (href: string, props: {target?: string; rel?: string} = {}) => render(<ContentLink href={href} {...props}>go</ContentLink>);
// jsdom does not navigate: a click that the link leaves alone stays unprevented
const click = (init: MouseEventInit = {}) => fireEvent.click(screen.getByText("go"), init);

afterEach(() => {cleanup(); vi.clearAllMocks(); router.mounted = true;});

describe("ContentLink", () => {
    it("opens a page of this site in place and prefetches it", () => {
        show(`${window.location.origin}/team`, {target: "_blank", rel: "noopener noreferrer"});
        fireEvent.pointerEnter(screen.getByText("go"));
        expect(router.prefetch).toHaveBeenCalledWith("/team");
        expect(click()).toBe(false);
        expect(router.push).toHaveBeenCalledWith("/team");
    });

    it("is no link for an address that is not a site path or a web address", () => {
        for (const href of ["javascript:alert(1)", "data:text/html,x", "//evil.example/", "/\\evil.example", "java\tscript:alert(1)"]) {
            show(href);
            expect(screen.getByText("go").getAttribute("href"), href).toBeNull();
            click();
            fireEvent.pointerEnter(screen.getByText("go"));
            cleanup();
        }
        expect(router.push).not.toHaveBeenCalled();
        expect(router.prefetch).not.toHaveBeenCalled();
    });

    it("stays a plain link where no router is mounted", () => {
        router.mounted = false;
        show("/team");
        expect(screen.getByText("go").getAttribute("href")).toBe("/team");
        expect(click()).toBe(true);
    });

    it("keeps the anchor's own behaviour for another site and for a new tab", () => {
        show("https://elsewhere.example/x", {target: "_blank", rel: "noopener noreferrer"});
        expect(click()).toBe(true);
        expect(screen.getByText("go").getAttribute("rel")).toBe("noopener noreferrer");
        cleanup();
        show("/team");
        expect(click({ctrlKey: true})).toBe(true);
        expect(router.push).not.toHaveBeenCalled();
    });
});
