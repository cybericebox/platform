// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {useState} from "react";
import {afterEach, expect, it, vi} from "vitest";
import type {FormBlock, FormField} from "@/api/manageParticipantForm";
import {FormCheckSettings, FormOptionsEditor} from "./FormFieldControls";
import {participantFormProblems} from "./participantFormEditor";

const seen = vi.fn<(field: FormField) => void>();
function Editor({first, part: Part}: {first: FormField; part: typeof FormOptionsEditor}) {
    const [blocks, setBlocks] = useState<FormBlock[]>([first]);
    return <Part blocks={blocks} index={0} disabled={false} errors={{}} onChange={next => {setBlocks(next); seen(next[0] as FormField);}} />;
}
const field: FormField = {id: "q", type: "field", key: "q", label: "Q", input: "select", options: ["a"]};
const inputs = () => screen.getAllByRole("textbox") as HTMLInputElement[];

afterEach(() => {cleanup(); seen.mockClear();});

it("has a field for every option: Enter adds the next one and takes the focus", () => {
    render(<Editor first={field} part={FormOptionsEditor} />);
    fireEvent.keyDown(inputs()[0], {key: "Enter"});
    expect(inputs().map(input => input.value)).toEqual(["a", ""]);
    expect(document.activeElement).toBe(inputs()[1]);
});

it("makes several options of several pasted lines", () => {
    render(<Editor first={{...field, options: ["a", "z"]}} part={FormOptionsEditor} />);
    fireEvent.paste(inputs()[0], {clipboardData: {getData: () => "b\n\n c \r\nd"}});
    expect(inputs().map(input => input.value)).toEqual(["b", "c", "d", "z"]);
});

it("switches the check on with a usual rule and refuses to save it unfinished", () => {
    render(<Editor first={{...field, input: "text", options: undefined}} part={FormCheckSettings} />);
    fireEvent.click(screen.getByRole("switch"));
    expect(seen.mock.lastCall![0].check).toEqual({type: "text", op: "email"});
    const problems = (check: FormField["check"]) => participantFormProblems({blocks: [{...field, input: "text", options: undefined, check}]}).map(problem => problem.field);
    expect(problems({type: "text", op: "email"})).toEqual([]);
    expect(problems({type: "text", op: "contains"})).toEqual(["check"]);
    expect(problems({type: "number", op: "between", min: 3, max: 1})).toEqual(["check"]);
    expect(problems({type: "pattern", op: "matches", value: "(?=a)"})).toEqual(["check"]);
});
