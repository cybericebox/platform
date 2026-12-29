import {readFileSync} from "node:fs";
import {join} from "node:path";
import {describe, expect, it} from "vitest";

// The fold button stands on the middle line of the logo and the name: it shares their row (SideMenu), nothing else does.
describe("the head of the side menus", () => {
    const own = readFileSync(join(__dirname, "sideHead.css"), "utf8");
    const shared = readFileSync(join(__dirname, "../../../../ui/styles/side-menu.css"), "utf8");
    it("centres the row and never top-aligns the button", () => {
        expect(shared).toContain(".ib-admin-side__row { display: flex; align-items: center;");
        expect(own).not.toMatch(/align-items:flex-start|grid-template/);
    });
    it("takes no room under the row when there is nothing to say there", () => {
        expect(shared).toContain(".ib-admin-side__under:empty { display: none; }");
    });
});
