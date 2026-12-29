// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {afterEach, expect, it} from "vitest";
import type {ParticipantForm} from "@/api/manageParticipantForm";
import {AnswersCard} from "./AnswersCard";

const form: ParticipantForm = {Version: 1, Enabled: true, Required: false, Document: {blocks: [{id: "c", type: "field", key: "city", input: "text", label: "Місто", editable: true,
    check: {type: "pattern", op: "matches", value: "(a+)+", message: "Лише літери a"}}]}};

afterEach(() => {cleanup(); sessionStorage.clear();});

it("shows a refusal of the server at its question, wrapped by the card or not", async () => {
    render(<AnswersCard scope="participant" title="Анкета" form={form} answers={{city: "a"}} missing={[]} canEdit
        onSave={async () => {throw new Error("Не збережено", {cause: {context: {field: "city"}}});}} />);
    fireEvent.click(screen.getByRole("button", {name: "Редагувати"}));
    fireEvent.change(screen.getByLabelText("Місто"), {target: {value: "bbb"}});
    fireEvent.submit(screen.getByLabelText("Місто").closest("form")!);
    expect((await screen.findByRole("alert")).textContent).toBe("Лише літери a");
    expect(screen.queryByText("Не збережено")).toBeNull();
});
