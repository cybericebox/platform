// @vitest-environment node
// «Завдання» is neuter and «модуль» masculine: a task must never be named by the word of a module.
import {readdirSync, readFileSync} from "node:fs";
import path from "node:path";
import {describe, expect, it} from "vitest";
import {moduleDifficultyKey, taskDifficultyKey} from "./difficulty";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const LEVELS = ["elementary", "easy", "medium", "hard", "expert"];
const messages = (file: string) => JSON.parse(readFileSync(path.join(ROOT, file), "utf8")) as Record<string, string>;
const shared = messages("ui/messages/uk.json");
// Where a level names a module (its average, or a filter over a list of modules).
const OF_MODULES = [
    "event/src/components/event/manage/exercises/AttachExerciseDialog.tsx", "event/src/components/event/manage/exercises/BigTaskOrder.tsx",
    "event/src/components/event/manage/exercises/CatalogStats.tsx", "event/src/components/event/manage/exercises/DemoModulesPage.tsx",
    "event/src/components/event/manage/exercises/ExerciseAttachments.tsx", "exercises/src/app/page.tsx",
    "exercises/src/components/exercises/ExerciseGeneralMetadata.tsx", "exercises/src/components/exercises/catalog/CatalogCells.tsx",
];
const sources = ["admin/src", "event/src", "exercises/src", "id/src", "ui/src"].flatMap(folder =>
    readdirSync(path.join(ROOT, folder), {recursive: true, encoding: "utf8"}).filter(file => /\.tsx?$/.test(file) && !/\.test\./.test(file)).map(file => `${folder}/${file}`));

describe("the words of the difficulty levels", () => {
    it.each(LEVELS)("%s: neuter for a task, masculine for a module", level => {
        expect(shared[taskDifficultyKey(level)]).toMatch(/[еє]$/);
        expect(shared[moduleDifficultyKey(level)]).toMatch(/[иі]й$/);
    });

    it("are kept once: no site has its own word for a level", () => {
        const words = new Set(LEVELS.flatMap(level => [shared[taskDifficultyKey(level)], shared[moduleDifficultyKey(level)]]));
        const own = ["admin", "event", "exercises", "id"].flatMap(site => Object.entries(messages(`${site}/messages/uk.json`))
            .filter(([key, value]) => /\.(difficulty|avgDifficulty|level)\.(elementary|easy|medium|hard|expert)$/.test(key) && words.has(value)).map(([key]) => `${site}: ${key}`));
        expect(own).toEqual([]);
    });

    it("take the module form only where a module is named", () => {
        const using = sources.filter(file => file !== "ui/src/difficulty/difficulty.ts" && readFileSync(path.join(ROOT, file), "utf8").includes("moduleDifficultyKey"));
        expect(using.sort()).toEqual([...OF_MODULES].sort());
    });
});
