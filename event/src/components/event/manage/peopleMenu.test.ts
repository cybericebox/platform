import {describe, expect, it} from "vitest";
import {menuPlace, visibleMenu, type MenuViewer} from "./managerMenu";

const viewer: MenuViewer = {jury: false, canManage: true, infrastructure: false, sensitive: false, analytics: false, teams: true};
const people = (patch: Partial<MenuViewer> = {}) => visibleMenu({...viewer, ...patch}).groups.find(group => group.id === "participation")!.items.find(item => item.id === "people");

describe("the page of teams and participants", () => {
    it("has four tabs in a team event and two in an individual one, named after what it holds", () => {
        expect(people()!.label()).toBe("Команди й учасники");
        expect(people()!.tabs.map(tab => tab.label())).toEqual(["Команди", "Учасники", "Поля команди", "Поля учасника"]);
        expect(people({teams: false})!.label()).toBe("Учасники");
        expect(people({teams: false})!.tabs.map(tab => tab.href)).toEqual(["/manage/participants", "/manage/participants/fields"]);
    });
    it("shows only the tabs whose list the viewer may read", () => {
        expect(people({keys: ["event.participants.list"]})!.tabs.map(tab => tab.href)).toEqual(["/manage/participants"]);
        expect(people({keys: ["event.read"]})).toBeUndefined();
    });
    it("finds the tab of each address", () => {
        expect(menuPlace("/manage/teams/fields")?.tab.href).toBe("/manage/teams/fields");
        expect(menuPlace("/manage/teams")?.tab.href).toBe("/manage/teams");
        expect(menuPlace("/manage/participants", "person=x")?.tab.href).toBe("/manage/participants");
    });
});
