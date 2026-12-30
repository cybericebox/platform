// @vitest-environment jsdom
import {cleanup, render, screen, within} from "@testing-library/react";
import {afterEach, describe, expect, it, vi} from "vitest";
import {PageAction, PageLine, PageName} from "./PageLine";

vi.mock("next/link", () => ({default: ({children, ...props}: React.ComponentProps<"a">) => <a {...props}>{children}</a>}));

const action = <PageAction><button type="submit" form="f">Save</button></PageAction>;
const at = (pathname: string) => render(<PageLine pathname={pathname}><form id="f">{action}</form></PageLine>);

afterEach(cleanup);

describe("the page line", () => {
    it("shows the tabs of the item with the open one marked, and takes the page's action", () => {
        const {container} = at("/manage/notifications/templates/site");
        const links = within(screen.getByRole("navigation")).getAllByRole("link");
        expect(links.map(link => link.getAttribute("href"))).toEqual(["/manage/notifications/templates/email", "/manage/notifications/templates/site"]);
        expect(links[1].getAttribute("aria-current")).toBe("page");
        expect(container.querySelector(".event-page-line__actions button")).not.toBeNull();
        expect(container.querySelector(".event-manage-savebar")).toBeNull();
    });

    it("names every page and takes its action, tabs or not", () => {
        const {container} = render(<PageLine pathname="/manage/staff" title="Персонал"><form id="f"><PageName>Персонал</PageName>{action}</form></PageLine>);
        expect(screen.getAllByRole("heading", {level: 1}).map(heading => heading.textContent)).toEqual(["Персонал"]);
        expect(screen.queryByRole("navigation")).toBeNull();
        expect(container.querySelector(".event-page-line__actions button")).not.toBeNull();
    });

    it("names every page of the notifications group; only one template's editor takes the line", () => {
        render(<PageLine pathname="/manage/notifications/journal" title="Журнал сповіщень"><p /></PageLine>);
        expect(screen.getByRole("heading", {level: 1}).textContent).toBe("Журнал сповіщень");
        cleanup();
        render(<PageLine pathname="/manage/notifications/templates/email/custom/1" title="Шаблони"><p /></PageLine>);
        expect(screen.queryByRole("heading", {level: 1})).toBeNull();
    });

    it("lets a page give its own name", () => {
        render(<PageLine pathname="/manage/content/pages/rules" title="Сторінки"><PageName own>Правила</PageName></PageLine>);
        expect(screen.getByRole("heading", {level: 1}).textContent).toBe("Правила");
    });
});
