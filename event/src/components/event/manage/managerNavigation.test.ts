import {describe, expect, it} from "vitest";
import {managerCrumbs, managerLocationTitle} from "./managerNavigation";

describe("manager location titles", () => {
    it("names a template page after its signal", () => {
        expect(managerLocationTitle("/manage/email/participant.event.finished", [])).toBe("Захід завершено");
        expect(managerLocationTitle("/manage/notifications/participant.event.start_reminder", [])).toBe("Нагадування про старт");
    });

    it("keeps the list and journal titles", () => {
        expect(managerLocationTitle("/manage/email", [])).toBe("Шаблони листів");
        expect(managerLocationTitle("/manage/mail-journal", [])).toBe("Журнал надсилання");
    });

    it("shows the section and the page as a trail", () => {
        expect(managerCrumbs("/manage/exercise-groups", [])?.map(crumb => crumb.label)).toEqual(["Модулі завдань", "Вигляд і порядок"]);
        expect(managerCrumbs("/manage/analytics/tasks", [])?.[0].label).toBe("Аналітика");
        expect(managerCrumbs("/manage/broadcasts/new", [])?.map(crumb => crumb.href)).toEqual([undefined, "/manage/broadcasts", undefined]);
        expect(managerCrumbs("/manage/email/custom/new", [])?.map(crumb => crumb.href)).toEqual([undefined, "/manage/email", undefined]);
        expect(managerCrumbs("/manage/email/custom/new", [])?.at(-1)?.label).toBe("Новий власний шаблон");
        expect(managerCrumbs("/manage/notifications/custom/0190c6a4-0000-7000-8000-000000000001", [])?.map(crumb => crumb.href)).toEqual([undefined, "/manage/notifications", undefined]);
        expect(managerCrumbs("/manage/notifications/custom/0190c6a4-0000-7000-8000-000000000001", [])?.at(-1)?.label).toBe("Власний шаблон");
    });

    it("names the analytics pages after the participation mode, and integrity under the tasks", () => {
        expect(managerCrumbs("/manage/analytics/teams", [])?.map(crumb => crumb.label)).toEqual(["Аналітика", "Команди"]);
        expect(managerCrumbs("/manage/analytics/teams", [], false)?.map(crumb => crumb.label)).toEqual(["Аналітика", "Учасники"]);
        expect(managerCrumbs("/manage/analytics/integrity", [])?.map(crumb => crumb.label)).toEqual(["Модулі завдань", "Доброчесність"]);
    });

    it("shows a top-level page as a single name", () => {
        expect(managerCrumbs("/manage", [])).toEqual([{label: "Підготовка заходу"}]);
    });

    it("names no section for an unknown address", () => {
        expect(managerCrumbs("/manage/challenges/", [])).toBeNull();
        expect(managerCrumbs("/manage/nowhere", [])).toBeNull();
        expect(managerLocationTitle("/manage/nowhere", [])).toBeNull();
    });
});
