import {describe, expect, it} from "vitest";
import uk from "../../../../messages/uk.json";
import en from "../../../../messages/en.json";

// The server orders the ranking by points, then by the earlier last solve: the page says it once, in the line that
// explains what the table shows.
describe("the tie rule of the results table", () => {
    it("is told for teams and for individual participants", () => {
        expect(uk["manage.results.subtitleTeams"]).toContain("За рівних балів вище команда, чиє останнє розвʼязання раніше.");
        expect(uk["manage.results.subtitle"]).toContain("За рівних балів вище той, чиє останнє розвʼязання раніше.");
        expect(en["manage.results.subtitleTeams"]).toContain("With equal points");
        expect(en["manage.results.subtitle"]).toContain("With equal points");
    });
});
