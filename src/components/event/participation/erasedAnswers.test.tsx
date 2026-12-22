// @vitest-environment jsdom
import {afterEach, describe, expect, it} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import type {ParticipantForm} from "@/api/manageParticipantForm";
import {AnswersList} from "@/components/event/manage/FieldColumns";
import {AnswersCard} from "./AnswersCard";
import {missingRequired} from "./answersModel";

afterEach(cleanup);
const form = {Enabled: true, Required: true, Document: {blocks: [{type: "field", id: "b1", key: "passport", label: "Паспорт", input: "text", required: true, editable: true}]}} as unknown as ParticipantForm;

describe("an answer removed after its retention period", () => {
    it("reads «Видалено» to the person and is not asked again", () => {
        render(<AnswersCard scope="participant" title="Анкета" form={form} answers={{}} missing={[]} erased={["passport"]} canEdit onSave={async () => {}} />);
        expect(screen.getByText("Видалено")).toBeTruthy();
        expect(missingRequired(form, {}, [], ["passport"])).toEqual([]);
        expect(missingRequired(form, {}, [])).toEqual(["passport"]);
    });

    it("reads «Видалено» to the staff, not a dash", () => {
        render(<AnswersList fields={form.Document.blocks as never} answers={{}} erased={["passport"]} />);
        expect(screen.getByText("Видалено")).toBeTruthy();
    });
});
