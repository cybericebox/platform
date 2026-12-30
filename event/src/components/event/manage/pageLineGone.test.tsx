// @vitest-environment jsdom
import {cleanup, render} from "@testing-library/react";
import {useState} from "react";
import {afterEach, expect, it, vi} from "vitest";
import {NotFoundScreen} from "../NotFoundScreen";
import {PageLine, PageTitleContext} from "./PageLine";

vi.mock("next/navigation", () => ({useRouter: () => ({push: vi.fn(), back: vi.fn()}), usePathname: () => "/manage/fairplay/signals"}));
afterEach(cleanup);

function Frame() {
    const [own, setOwn] = useState<string | null>(null);
    return <PageTitleContext.Provider value={setOwn}><PageLine pathname="/manage/fairplay/signals" gone={own === ""} title={own === "" ? undefined : "Порушення"}><NotFoundScreen block /></PageLine></PageTitleContext.Provider>;
}

it("names no page over a 404", () => {
    const {container, queryByRole} = render(<Frame />);
    expect((container.querySelector(".event-page-line") as HTMLElement).hidden).toBe(true);
    expect(queryByRole("heading", {name: "Порушення"})).toBeNull();
});
