// @vitest-environment jsdom
import {cleanup, render} from "@testing-library/react";
import {afterEach, expect, it, vi} from "vitest";
import {useRef} from "react";
import {useFittedWidths} from "./useFittedWidths";

afterEach(() => {cleanup(); vi.unstubAllGlobals();});

it("narrows a column no further than its floor", () => {
    vi.stubGlobal("ResizeObserver", class {constructor(private readonly report: (entries: unknown[]) => void) {} observe() {this.report([{contentRect: {width: 300}}]);} disconnect() {}});
    let widths: number[] = [];
    function Probe() {
        const box = useRef<HTMLDivElement>(null);
        const widthOf = useFittedWidths(box, ["a", "b"], {widthOf: () => 200, floorOf: key => key === "a" ? 130 : undefined, identity: "x", fixed: 0});
        widths = [widthOf("a"), widthOf("b")];
        return <div ref={box} />;
    }
    render(<Probe />);
    expect(widths[0]).toBeGreaterThanOrEqual(130);
    expect(widths[1]).toBeLessThan(widths[0]);
});
