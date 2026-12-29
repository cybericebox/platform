// @vitest-environment jsdom
import {afterEach, describe, expect, it} from "vitest";
import {cleanup, render} from "@testing-library/react";
import {bigTaskSchema} from "@/api/participantChallenges";
import {buildBigTasks} from "./bigTaskModel";
import {ModuleTags} from "./ModuleTags";

afterEach(cleanup);

const info = (extra: object) => bigTaskSchema.parse({ID: "00000000-0000-4000-8000-000000000001", Name: "Web", State: "open", ...extra});

describe("the tags of a module", () => {
    it("are shown as the board sends them", () => {
        const [task] = buildBigTasks([], [info({Tags: ["web", "incident"]})]);
        const {container} = render(<ModuleTags tags={task.tags} />);
        expect([...container.querySelectorAll(".ib-tag")].map(node => node.textContent)).toEqual(["web", "incident"]);
    });

    it("leave nothing behind when the board sends none", () => {
        const [task] = buildBigTasks([], [info({})]);
        expect(render(<ModuleTags tags={task.tags} />).container.innerHTML).toBe("");
    });
});
