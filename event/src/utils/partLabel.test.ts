import {describe, expect, it} from "vitest";
import {t} from "@/i18n/t";
import {namedParts, partDates, partLabel, partOptions} from "./partLabel";

const part = (ID: string, Name: string) => ({ID, Name, OpensAt: "2026-10-01T10:00:00Z", ClosesAt: "2026-10-01T12:00:00Z"});

describe("parts of an event", () => {
    it("offers no part for an ordinary event: one part without a name", () => {
        expect(namedParts([part("a", "")])).toEqual([]);
        expect(namedParts([part("a", "Фінал")])).toHaveLength(1);
        expect(namedParts([part("a", ""), part("b", "")])).toHaveLength(2);
    });
    it("calls a part by its name, else by its number, never by its time", () => {
        const all = [part("a", "Відбір"), part("b", "")];
        expect(partLabel(all[0], all)).toBe("Відбір");
        expect(partLabel(all[1], all)).toBe(t("manage.stages.partN", {n: 2}));
        expect(partLabel({PartID: "b", Name: ""}, all)).toBe(t("manage.stages.partN", {n: 2}));
    });
    it("says the dates apart from the name, the day once when the part ends on it", () => {
        expect(partDates(part("a", ""))).toMatch(/– \d{2}:\d{2}$/);
        expect(partDates({OpensAt: "2026-10-01T10:00:00Z", ClosesAt: "2026-10-03T10:00:00Z"}).split(",")).toHaveLength(3);
        expect(partDates({OpensAt: "2026-10-01T10:00:00Z", ClosesAt: ""})).not.toContain("–");
        const all = [part("a", ""), part("b", "Фінал")];
        expect(partOptions(all, all)).toEqual([{value: "a", label: t("manage.stages.partN", {n: 1}), description: partDates(all[0])}, {value: "b", label: "Фінал", description: undefined}]);
    });
});
