// @vitest-environment jsdom
import {afterEach, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import type {ContentDocument} from "@/types/eventContent";
import {ContentBlocks} from "./ContentBlocks";
import {InFrame, PageColumn} from "./PageColumn";

vi.mock("next/navigation", async original => ({...await original<typeof import("next/navigation")>(), usePathname: () => "/rules"}));
afterEach(cleanup);

const document: ContentDocument = {blocks: [{id: "text", type: "text"}]};
const blocks = <ContentBlocks document={document} variables={{}} title="Правила" />;

it("names a text page of the organisers once, inside the event and outside it", () => {
    render(<PageColumn title="Правила" document={document}>{blocks}</PageColumn>);
    expect(screen.getAllByRole("heading", {level: 1})).toHaveLength(1);
    cleanup();
    render(<InFrame><PageColumn title="Правила" document={document}>{blocks}</PageColumn></InFrame>);
    expect(screen.getAllByRole("heading", {level: 1})).toHaveLength(1);
});

it("keeps the hidden title where the page shows none", () => {
    render(blocks);
    expect(screen.getByRole("heading", {level: 1}).textContent).toBe("Правила");
});
