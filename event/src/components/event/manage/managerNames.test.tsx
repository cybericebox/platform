import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {describe, expect, it} from "vitest";
import uk from "../../../../messages/uk.json";
import {menuGroups, topMenu} from "./managerMenu";

// Every page redrawn behind the page line keeps its own heading for screen readers.
const headed: Record<string, string> = {
    "now/NowPage.tsx": "manage.now.title",
    "../../../app/manage/settings/page.tsx": "manage.settings.title",
    "../../../app/manage/schedule/page.tsx": "manage.schedule.title",
    "../../../app/manage/participation/page.tsx": "manage.participation.title",
};
const items = [...topMenu, ...menuGroups.flatMap(group => group.items)];
const ukrainian = uk as Record<string, string>;

describe("the names of the panel", () => {
    it("repeat in no two items of the menu", () => {
        const labels = items.map(item => item.label());
        expect(labels.filter((label, index) => labels.indexOf(label) !== index)).toEqual([]);
    });

    it("repeat in no two tabs of one item", () => {
        for (const item of items) {
            const labels = item.tabs.map(tab => tab.label());
            expect(new Set(labels).size, item.id).toBe(labels.length);
        }
    });

    it("has a heading on every redrawn page", () => {
        for (const [file, key] of Object.entries(headed)) {
            expect(ukrainian[key], key).toBeTruthy();
            expect(readFileSync(resolve(__dirname, file), "utf8"), file).toContain(`t("${key}")`);
        }
    });
});
