// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, renderHook} from "@testing-library/react";
import {useInnerPage} from "./useInnerPage";

const route = vi.hoisted(() => ({pathname: "/rules"}));
vi.mock("next/navigation", () => ({usePathname: () => route.pathname}));

afterEach(cleanup);

const read = (path: string, signedIn = true) => {
    route.pathname = path;
    return renderHook(() => useInnerPage(signedIn)).result.current;
};

describe("useInnerPage", () => {
    it("knows the working pages", () => {
        expect(read("/challenges", false)).toBe(true);
        expect(read("/team/abc")).toBe(true);
    });
    it.each(["/rules", "/faq", "/p/rules"])("keeps a signed-in person in the side menu on the organisers' page %s", path => {
        expect(read(path)).toBe(true);
    });
    it.each(["/", "/join", "/invite", "/live", "/manage"])("leaves %s as it is", path => {
        expect(read(path)).toBe(false);
    });
    it("gives a guest the navbar on every organisers' page", () => {
        expect(read("/rules", false)).toBe(false);
    });
});
