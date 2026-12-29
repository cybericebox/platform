import {describe, expect, it} from "vitest";
import {freezeLine} from "./freezeLine";

const t = (key: string) => key;
const start = new Date("2026-12-29T09:00:00Z"), finish = "2026-12-29T12:00:00Z";

describe("the line of the freeze", () => {
    it("says it will freeze before the moment and since when after it", () => {
        expect(freezeLine(t, start, finish, true, Date.parse("2026-12-29T08:00:00Z"))).toBe("manage.results.settings.lineLead");
        expect(freezeLine(t, start, finish, true, Date.parse("2026-12-29T10:00:00Z"))).toBe("manage.results.settings.lineSince");
        expect(freezeLine(t, start, finish, false, Date.parse("2026-12-29T13:00:00Z"))).toBe("manage.results.settings.lineSince");
    });
    it("says nothing when the finish has opened the board again", () => {
        expect(freezeLine(t, start, finish, true, Date.parse("2026-12-29T13:00:00Z"))).toBe("");
    });
});
