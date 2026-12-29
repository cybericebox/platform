"use client";

import { useT } from "@/i18n/useT"
import type {QuestionChoices, QuestionChoiceVariant} from "@/api/manageCorrections";
import type {AnswerOptions} from "@/api/participantChallenges";
import {ChoiceAnswer} from "@/components/event/challenges/ChoiceAnswer";
import type {Choice} from "@/components/event/challenges/answerChoice";
import {EventSelect} from "@/components/ui/EventSelect";
import {choiceWords} from "./choiceWords";

// The same fields the participant answers with, over the items of one variant.
export function choiceAnswerOf(type: QuestionChoices["Type"], variant: QuestionChoiceVariant): AnswerOptions {
    const items = (list: {ID: string; Text: string}[]) => list.map(item => ({id: item.ID, text: item.Text}));
    return {type, options: items(variant.Options), left: items(variant.Left), right: items(variant.Right), input_hint: ""};
}

// «Прийняти ще одну відповідь» of a choice or a matching question: the variant, what is right now, and the new set.
export function ChoiceCorrection({type, variants, variant, onVariant, value, onChange, error, concealed}: {
    type: QuestionChoices["Type"]; variants: QuestionChoiceVariant[]; variant: QuestionChoiceVariant; onVariant: (index: number) => void;
    value: Choice; onChange: (value: Choice) => void; error?: string;
    /** What is right now is not shown (the window opened from the attempts). */
    concealed?: boolean;
}) {
    const t = useT()
    const label = (item: QuestionChoiceVariant) => t("manage.corrections.variantOption", {number: item.VariantIndex + 1, teams: item.Teams});
    const key = concealed ? "" : choiceWords(variant, variant.Key);
    return <div className={`ib-field${error ? " is-invalid" : ""}`}>
        {variants.length > 1 && <EventSelect ariaLabel={t("manage.corrections.variant")} value={String(variant.VariantIndex)} onValueChange={next => onVariant(Number(next))}
            options={variants.map(item => ({value: String(item.VariantIndex), label: label(item)}))} />}
        {key && <p className="event-correction__nothing">{t("manage.corrections.key", {answer: key})}</p>}
        {!concealed && variant.Accepted.map((set, index) => <p key={index} className="event-correction__nothing">{t("manage.corrections.accepted", {answer: choiceWords(variant, set) ?? ""})}</p>)}
        <ChoiceAnswer key={variant.VariantIndex} answer={choiceAnswerOf(type, variant)} value={value} onChange={onChange} disabled={false} name="correction-choice" describedBy={error ? "correction-choice-error" : undefined} />
        {error && <p className="ib-field__error" id="correction-choice-error" role="alert">{error}</p>}
    </div>;
}
