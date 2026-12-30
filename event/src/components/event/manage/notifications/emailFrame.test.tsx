// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen} from "@testing-library/react";
import {EmailHtmlFrame} from "@ui/templates/preview/EmailHtmlFrame";

let resize: ResizeObserverCallback;
let disconnect: ReturnType<typeof vi.fn>;
beforeEach(() => {
    disconnect = vi.fn();
    vi.stubGlobal("ResizeObserver", class {
        constructor(callback: ResizeObserverCallback) { resize = callback; }
        observe() {}
        disconnect = disconnect;
    });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({width: 320, height: 480, x: 0, y: 0, top: 0, bottom: 480, left: 0, right: 320, toJSON: () => ({})});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const document = '<html><head><style>@media(max-width:400px){p{font-size:20px}}</style></head><body><p>Message and footer</p></body></html>';

describe("responsive email preview", () => {
    it("changes the actual iframe viewport without replacing the message or its sandbox", () => {
        render(<EmailHtmlFrame document={value => value} html={document} />);
        const iframe = screen.getByTitle("Перегляд листа") as HTMLIFrameElement;
        expect(screen.getByRole("group", {name: "Розмір перегляду листа"})).toBeTruthy();
        expect(iframe.style.width).toBe("1024px");
        expect(screen.getByRole("button", {name: /Компʼютер/}).getAttribute("aria-pressed")).toBe("true");
        fireEvent.click(screen.getByRole("button", {name: /Телефон/}));
        expect(iframe.style.width).toBe("390px");
        expect(iframe.getAttribute("width")).toBe("390");
        expect(screen.getByRole("button", {name: /Телефон/}).getAttribute("aria-pressed")).toBe("true");
        expect(screen.getByRole("button", {name: /Компʼютер/}).getAttribute("aria-pressed")).toBe("false");
        fireEvent.click(screen.getByRole("button", {name: /Планшет/}));
        expect(iframe.style.width).toBe("768px");
        expect(screen.getByTitle("Перегляд листа")).toBe(iframe);
        expect(iframe.getAttribute("srcdoc")).toBe(document);
        expect(iframe.getAttribute("sandbox")).toBe("");
        expect(iframe.getAttribute("scrolling")).toBe("yes");
        expect(iframe.tabIndex).toBe(0);
    });
    it("fits narrow and resized containers while preserving each device's real layout width", () => {
        const {unmount} = render(<EmailHtmlFrame document={value => value} html={document} />);
        const iframe = screen.getByTitle("Перегляд листа") as HTMLIFrameElement;
        expect(iframe.style.transform).toBe("scale(0.3125)");
        expect(iframe.parentElement?.style.width).toBe("320px");
        expect(iframe.style.height).toBe("1536px");
        act(() => resize([{contentRect: {width: 1200, height: 560}} as ResizeObserverEntry], {} as ResizeObserver));
        expect(iframe.style.width).toBe("1024px");
        expect(iframe.style.transform).toBe("scale(1)");
        expect(iframe.parentElement?.style.width).toBe("1024px");
        unmount();
        expect(disconnect).toHaveBeenCalledOnce();
    });
    it("starts with a readable phone viewport on a narrow device", () => {
        const previous = window.innerWidth;
        Object.defineProperty(window, "innerWidth", {configurable: true, value: 390});
        try {
            render(<EmailHtmlFrame document={value => value} html={document} />);
            expect(screen.getByRole("button", {name: /Телефон/}).getAttribute("aria-pressed")).toBe("true");
            expect((screen.getByTitle("Перегляд листа") as HTMLIFrameElement).style.width).toBe("390px");
        } finally {Object.defineProperty(window, "innerWidth", {configurable: true, value: previous});}
    });
    it("preserves the selected device across loading and content updates", () => {
        const {rerender} = render(<EmailHtmlFrame><div>Event loading state</div></EmailHtmlFrame>);
        fireEvent.click(screen.getByRole("button", {name: /Телефон/}));
        expect(screen.getByText("Event loading state")).toBeTruthy();
        rerender(<EmailHtmlFrame document={value => value} html={document} />);
        expect((screen.getByTitle("Перегляд листа") as HTMLIFrameElement).style.width).toBe("390px");
        rerender(<EmailHtmlFrame document={value => value} html="<p>Updated footer</p>" />);
        expect(screen.getByTitle("Перегляд листа").getAttribute("srcdoc")).toBe("<p>Updated footer</p>");
        expect(screen.getByRole("button", {name: /Телефон/}).getAttribute("aria-pressed")).toBe("true");
    });
});
