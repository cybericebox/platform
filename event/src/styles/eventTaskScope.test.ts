import {readFileSync} from "node:fs";
import {join} from "node:path";
import {describe, expect, it} from "vitest";

// The list view's fold button and the panel's folded blocks of a task share a class name: a rule of the button that
// reaches the block lays its title and its fields side by side, the title one letter wide.
describe("the fold button of the task list", () => {
    it("is styled as a button only", () => {
        const css = readFileSync(join(__dirname, "event-task.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
        const selectors = css.split("{").map(part => part.slice(part.lastIndexOf("}") + 1)).flatMap(list => list.split(",")).filter(selector => /\.event-task__fold(?![\w-])/.test(selector));
        expect(selectors.length).toBeGreaterThan(0);
        expect(selectors.filter(selector => !/button\.event-task__fold(?![\w-])/.test(selector))).toEqual([]);
    });
});
