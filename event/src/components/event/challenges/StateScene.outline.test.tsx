// @vitest-environment jsdom
import {afterEach, expect, it} from "vitest";
import {cleanup, render} from "@testing-library/react";
import {StateScene} from "./StateScene";

afterEach(cleanup);

it("puts the outline that means the state in the corner, never the thing the picture shows", () => {
    const want = {before: "servers", break: "servers", hidden: "servers", pending: "laptop", noTeam: "laptop", finished: "shield", closed: "shield", unsolved: "network"} as const;
    for (const [kind, outline] of Object.entries(want)) {
        const {container} = render(<StateScene kind={kind as keyof typeof want} title="t" />);
        expect(container.querySelector("[data-page-outline]")?.getAttribute("data-page-outline")).toBe(outline);
        cleanup();
    }
});
