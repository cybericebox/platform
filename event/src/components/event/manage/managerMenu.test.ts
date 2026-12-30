import {readdirSync, readFileSync} from "node:fs";
import {join, relative} from "node:path";
import {describe, expect, it} from "vitest";
import {menuGroups, menuPlace, topMenu, visibleMenu, type MenuViewer} from "./managerMenu";

const root = join(__dirname, "../../../app/manage");
const pages = (dir: string): string[] => readdirSync(dir, {withFileTypes: true}).flatMap(entry =>
    entry.isDirectory() ? pages(join(dir, entry.name)) : entry.name === "page.tsx" ? [join(dir, entry.name)] : []);
// Every address of the panel that shows a page of its own (a redirect is only an old address).
const addresses = pages(root).filter(file => !/\bredirect\(/.test(readFileSync(file, "utf8")))
    .map(file => `/manage/${relative(root, file)}`.replace(/\/?page\.tsx$/, "").replace("[slug]", "about").replace("[id]", "1").replace("[signal]", "x"));

const tabs = [...topMenu, ...menuGroups.flatMap(group => group.items)].flatMap(item => item.tabs.map(entry => entry.href));
const owner: MenuViewer = {jury: false, canManage: true, keys: ["event.staff.read"], infrastructure: true, sensitive: true, analytics: true, teams: true};
const ids = (viewer: MenuViewer) => visibleMenu(viewer).groups.flatMap(group => group.items.map(item => item.id));

describe("the organizer's menu", () => {
    it("leaves no page without a place", () => {
        expect(addresses.length).toBeGreaterThan(30);
        // The organizer's own pages are not in the model: the shell lists them from the server in the «Pages» group.
        expect(addresses.filter(address => !address.startsWith("/manage/content/pages/") && !menuPlace(address))).toEqual([]);
    });

    it("names every page once", () => {
        expect(new Set(tabs).size).toBe(tabs.length);
    });

    it("places a nested page and a tab of a query under their item", () => {
        expect(menuPlace("/manage/notifications/broadcasts/new")?.item.id).toBe("broadcasts");
        expect(menuPlace("/manage/notifications/templates/email/custom/1")?.item.id).toBe("templates");
        expect(menuPlace("/manage/modules/demo")?.tab.href).toBe("/manage/modules/demo");
        expect(menuPlace("/manage/modules")?.tab.href).toBe("/manage/modules");
        expect(menuPlace("/manage/")?.item.id).toBe("now");
        expect(menuPlace("/manage/setup")?.item.id).toBe("prepare");
        expect(menuPlace("/manage/unknown")).toBeNull();
    });

    it("keeps what each viewer could see", () => {
        expect(ids(owner)).toContain("stands");
        expect(ids({...owner, infrastructure: false})).not.toContain("stands");
        expect(ids({...owner, keys: []})).not.toContain("staff");
        expect(ids({...owner, analytics: false})).not.toContain("analytics-tasks");
        expect(ids({...owner, teams: false})).not.toContain("teams");
        const plain = visibleMenu({...owner, sensitive: false}).groups.flatMap(group => group.items);
        expect(plain.find(item => item.id === "fairplay")).toBeUndefined();
        const juror = visibleMenu({...owner, jury: true});
        expect(juror.top).toEqual([]);
        expect(juror.groups.flatMap(group => group.items.flatMap(item => item.tabs.map(entry => entry.href)))).toEqual(["/manage/fairplay", "/manage/fairplay/reports"]);
    });
});
