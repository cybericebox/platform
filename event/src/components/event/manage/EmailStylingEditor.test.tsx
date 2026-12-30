// @vitest-environment jsdom
import {cleanup, fireEvent, render} from "@testing-library/react";
import {useState} from "react";
import {afterEach, expect, it, vi} from "vitest";
import {EmailStylingEditor} from "./EmailStylingEditor";

const seen = vi.fn();
function Editor() {
    const [styling, setStyling] = useState<Record<string, unknown>>({cta_font_size: "16px"});
    return <EmailStylingEditor styling={styling} disabled={false} brand={new Proxy({}, {get: () => "#000000"}) as never} onChange={next => {setStyling(next); seen(next);}} />;
}
afterEach(() => {cleanup(); seen.mockClear();});

it("leaves nothing changed when a value is typed and taken back", () => {
    render(<Editor />);
    for (const [id, shown] of [["cta_border_radius", "4"], ["cta_font_size", "16"]]) {
        const input = document.getElementById(`event-email-styling-${id}`)!;
        fireEvent.change(input, {target: {value: "20"}});
        fireEvent.change(input, {target: {value: shown}});
        expect(seen.mock.lastCall![0]).toEqual({cta_font_size: "16px"});
    }
});
