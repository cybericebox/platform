import {describe, expect, it} from "vitest";
import type {FormField} from "@/api/manageParticipantForm";
import {answerError, browserPattern, type AnswerCheck} from "./answerCheck";
import {checkErrors, serverFieldErrors} from "./answerErrors";
import {parseFieldCell} from "./manage/invites/csvFields";

const question = (input: FormField["input"], check?: AnswerCheck, extra: Partial<FormField> = {}): FormField => ({id: "q", type: "field", key: "q", label: "Q", input, check, ...extra});

describe("answer checks on the page", () => {
    it.each<[FormField["input"], AnswerCheck, unknown, unknown]>([
        ["text", {type: "text", op: "email"}, " a@b.ua ", "a@b"],
        ["text", {type: "text", op: "url"}, "https://a.ua/x", "a.ua"],
        ["text", {type: "text", op: "phone"}, "+380 (67) 123-45-67", "12345"],
        ["text", {type: "text", op: "contains", value: "ICE"}, "xICE", "ice"],
        ["text", {type: "number", op: "integer"}, "7", "7.5"],
        ["text", {type: "number", op: "gt", min: 3}, "3,5", "3"],
        ["text", {type: "number", op: "between", min: 1, max: 3}, "3", "4"],
        ["number", {type: "number", op: "range", integer: true, min: 1}, 2, 1.5],
        ["long_text", {type: "length", op: "min", min: 3}, "абв", "аб"],
        ["text", {type: "pattern", op: "matches", value: "[A-Z]{2}|x"}, "AB", "ABC"],
        ["multi_select", {type: "count", op: "exactly", min: 2}, ["a", "b"], ["a"]],
    ])("%s %o", (input, check, good, bad) => {
        const field = question(input, check);
        expect(answerError(field, good)).toBeUndefined();
        expect(answerError(field, bad)).toBeTruthy();
        expect(answerError(field, bad, bad)).toBeUndefined();
    });

    it("says the organiser's own text, else the usual one, and nothing for an empty answer", () => {
        expect(answerError(question("text", {type: "text", op: "phone", message: "Свій"}), "x")).toBe("Свій");
        expect(answerError(question("text", {type: "text", op: "phone"}), "x")).toContain("+380");
        expect(answerError(question("text", {type: "text", op: "phone"}), "")).toBeUndefined();
        expect(answerError(question("number", undefined, {look: "scale", scaleMax: 5}), 6)).toBeTruthy();
    });

    it("leaves a slow or foreign pattern to the server", () => {
        for (const pattern of ["(a+)+", "a*a*a*", "(?i)a", "[[:alpha:]]", "\\Aa", "["]) expect(browserPattern(pattern)).toBeNull();
        expect(answerError(question("text", {type: "pattern", op: "matches", value: "(a+)+"}), "b")).toBeUndefined();
    });

    it("does not check a hidden question", () => {
        const gate: FormField = {id: "g", type: "field", key: "g", label: "G", input: "checkbox"};
        const phone = question("text", {type: "text", op: "phone"}, {condition: {fieldKey: "g", operator: "equals", value: true}});
        expect(checkErrors([gate, phone], {g: false, q: "x"})).toEqual({});
        expect(Object.keys(checkErrors([gate, phone], {g: true, q: "x"}))).toEqual(["q"]);
    });
});

describe("a refusal of the server and of a CSV cell", () => {
    it("speaks at the field the server named, also for a rule the browser does not run", () => {
        const field = question("text", {type: "pattern", op: "matches", value: "(a+)+", message: "Лише а"});
        expect(serverFieldErrors([field], {q: "b"}, {context: {field: "q"}})).toEqual({q: "Лише а"});
        expect(serverFieldErrors([field], {}, {context: {field: "q"}})!.q).toBeTruthy();
        expect(serverFieldErrors([field], {q: "b"}, {context: {field: "other"}})).toBeNull();
        expect(serverFieldErrors([field], {q: "b"}, new Error("x"))).toBeNull();
        expect(serverFieldErrors([field], {q: "b"}, new Error("Не збережено", {cause: {context: {field: "q"}}}))).toEqual({q: "Лише а"});
    });

    it("names the column and the reason of a value that does not pass", () => {
        const column = {code: "phone", scope: "participant" as const, required: false, field: question("text", {type: "text", op: "phone", message: "Свій"})};
        expect(parseFieldCell(column, "x").issue).toEqual({code: "check", column: "phone", value: "x", reason: "Свій"});
        expect(parseFieldCell(column, "+380671234567").value).toBe("+380671234567");
    });
});
