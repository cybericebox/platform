// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {PageLine, PageName} from "./PageLine";

vi.mock("next/link", () => ({default: ({href, children}: {href: string; children: React.ReactNode}) => <a href={href}>{children}</a>}));

afterEach(cleanup);

const line = (name: string | null) => <PageLine pathname="/manage/content/pages/faq" title="Menu name">{name === null ? <p>loading</p> : <PageName own>{name}</PageName>}</PageLine>;

// A page that loads first shows the menu's name and only then claims the line with its own one.
describe("the page's own name in the line", () => {
    it("survives being claimed after the menu name was already shown", () => {
        const view = render(line(null));
        view.rerender(line("Rules"));
        expect(screen.getByRole("heading").textContent).toBe("Rules");
        view.rerender(line("Rules of the event"));
        expect(screen.getByRole("heading").textContent).toBe("Rules of the event");
        view.rerender(line(null));
        expect(screen.getByRole("heading").textContent).toBe("Menu name");
        view.rerender(line("Rules"));
        view.unmount();
    });
});
