import {describe, expect, it} from "vitest";
import uk from "../../../../../messages/uk.json";
import en from "../../../../../messages/en.json";
import {BACKEND_ACTIONS, BACKEND_OBJECTS, CODE_VALUES, FACT_KEYS, JOURNAL_GROUPS, journalChanges, changeText} from "./journalModel";

const catalogs = {uk: uk as Record<string, string>, en: en as Record<string, string>};

// The words of the log: every fact the backend writes and every code of a closed list has its word in both languages,
// so «Стан: змінено» can only be a code the backend starts to write after this one.
describe("the words of the journal", () => {
    for (const [name, catalog] of Object.entries(catalogs)) {
        it(`has a name for every fact key (${name})`, () => {
            const missing = FACT_KEYS.filter(key => !catalog[`manage.eventJournal.fact.${key}`]);
            expect(missing).toEqual([]);
        });
        it(`has a name for every action, its group and every object the backend writes (${name})`, () => {
            const missing = [
                ...BACKEND_ACTIONS.filter(action => !catalog[`manage.eventJournal.action.${action}`]),
                ...BACKEND_ACTIONS.map(action => action.split(".")[0]).filter(group => !(JOURNAL_GROUPS as readonly string[]).includes(group) || !catalog[`manage.eventJournal.group.${group}`]),
                ...BACKEND_OBJECTS.filter(object => !catalog[`manage.eventJournal.object.${object}`]),
            ];
            expect(missing).toEqual([]);
        });
        it(`has a word for every code of every closed list (${name})`, () => {
            const missing = Object.entries(CODE_VALUES).flatMap(([key, values]) => values.filter(value => !catalog[`manage.eventJournal.value.${key}.${value}`]).map(value => `${key}.${value}`));
            expect(missing).toEqual([]);
        });
    }
    it("says every listed code in words and only a new one as changed", () => {
        for (const [key, values] of Object.entries(CODE_VALUES)) {
            for (const value of values) {
                const [change] = journalChanges({Before: {}, After: {[key]: value}});
                expect(changeText(change), `${key}=${value}`).not.toMatch(/змінено$/);
            }
            const [unknown] = journalChanges({Before: {}, After: {[key]: "a_code_of_the_future"}});
            expect(changeText(unknown)).toMatch(/: змінено$/);
        }
    });
});
