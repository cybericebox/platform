import {describe, expect, it} from "vitest";
import {NOTIFICATION_PAGES} from "@ui/notifications/menu";
import {menuGroups} from "./managerMenu";

// «Сповіщення» is the same group in both panels (page standard 16.21).
describe("the notifications group of the event panel", () => {
    it("is the shared list: the same items in the same order, at the same addresses", () => {
        const items = menuGroups.find(group => group.id === "notifications")!.items;
        expect(items.map(item => item.id)).toEqual(NOTIFICATION_PAGES.map(page => page.id));
        expect(items.map(item => item.icon)).toEqual(NOTIFICATION_PAGES.map(page => page.icon));
        expect(items.map(item => item.tabs[0].href.replace("/manage/notifications/", "").split("/")[0])).toEqual(NOTIFICATION_PAGES.map(page => page.path));
    });
});
