import {describe, expect, it} from "vitest";
import {managerCrumbs, managerLocationTitle} from "./managerNavigation";

describe("manager location titles", () => {
    it("names a template page after its signal", () => {
        expect(managerLocationTitle("/manage/notifications/templates/email/participant.event.finished", [])).toBe("Захід завершено");
        expect(managerLocationTitle("/manage/notifications/templates/site/participant.event.start_reminder", [])).toBe("Нагадування про старт");
    });

    it("keeps the list and journal titles", () => {
        expect(managerLocationTitle("/manage/notifications/templates/email", [])).toBe("Шаблони листів");
        expect(managerLocationTitle("/manage/notifications/journal", [])).toBe("Журнал сповіщень");
    });

    it("shows the section and the page as a trail", () => {
        expect(managerCrumbs("/manage/modules/order", [])?.map(crumb => crumb.label)).toEqual(["Завдання", "Порядок і вигляд"]);
        expect(managerCrumbs("/manage/results/analytics/tasks", [])?.[0].label).toBe("Аналітика");
        expect(managerCrumbs("/manage/notifications/broadcasts/new", [])?.map(crumb => crumb.href)).toEqual([undefined, "/manage/notifications/broadcasts", undefined]);
        expect(managerCrumbs("/manage/notifications/templates/email/custom/new", [])?.map(crumb => crumb.href)).toEqual([undefined, "/manage/notifications/templates/email", undefined]);
        expect(managerCrumbs("/manage/notifications/templates/email/custom/new", [])?.at(-1)?.label).toBe("Новий власний шаблон");
        expect(managerCrumbs("/manage/notifications/templates/site/custom/0190c6a4-0000-7000-8000-000000000001", [])?.map(crumb => crumb.href)).toEqual([undefined, "/manage/notifications/templates/site", undefined]);
        expect(managerCrumbs("/manage/notifications/templates/site/custom/0190c6a4-0000-7000-8000-000000000001", [])?.at(-1)?.label).toBe("Власний шаблон");
    });

    it("names the analytics pages after the participation mode, and the signals under control", () => {
        expect(managerCrumbs("/manage/results/analytics/teams", [])?.map(crumb => crumb.label)).toEqual(["Аналітика", "Команди"]);
        expect(managerCrumbs("/manage/results/analytics/teams", [], false)?.map(crumb => crumb.label)).toEqual(["Аналітика", "Учасники"]);
    });

    it("shows a top-level page as a single name", () => {
        expect(managerCrumbs("/manage", [])).toEqual([{label: "Головна"}]);
        expect(managerCrumbs("/manage/setup", [])).toEqual([{label: "Підготовка заходу"}]);
    });

    it("names no section for an unknown address", () => {
        expect(managerCrumbs("/manage/challenges/", [])).toBeNull();
        expect(managerCrumbs("/manage/nowhere", [])).toBeNull();
        expect(managerLocationTitle("/manage/nowhere", [])).toBeNull();
    });
});
