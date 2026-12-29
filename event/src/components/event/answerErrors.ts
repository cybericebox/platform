import {useState, type FocusEvent} from "react";
import type {FormBlock, FormField} from "@/api/manageParticipantForm";
import {isFormField} from "@/components/event/manage/participantFormEditor";
import {answerError, checkText} from "./answerCheck";
import {t} from "@/i18n/t";
import {visibleFieldKeys} from "./formVisibility";

type Answers = Record<string, unknown>;

// The errors of the checks over a whole form, by question key; hidden questions and stored answers are not checked.
export function checkErrors(blocks: FormBlock[], answers: Answers, stored: Answers = {}): Record<string, string> {
    const shown = visibleFieldKeys(blocks, answers as Parameters<typeof visibleFieldKeys>[1]);
    const errors: Record<string, string> = {};
    for (const block of blocks) {
        if (!isFormField(block) || !shown.has(block.key)) continue;
        const error = answerError(block, answers[block.key], stored[block.key]);
        if (error) errors[block.key] = error;
    }
    return errors;
}

// A check speaks once the person has left its field, and follows what is typed after that. `stored` is what the form
// opened with when the caller does not say otherwise.
export function useAnswerErrors(answers: Answers, stored?: Answers) {
    const [opened] = useState(() => answers);
    const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
    return {
        errorFor: (field: FormField) => left.has(field.key) ? answerError(field, answers[field.key], (stored ?? opened)[field.key]) : undefined,
        leave: (key: string) => (event: FocusEvent<HTMLElement>) => {
            if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
            setLeft(current => current.has(key) ? current : new Set(current).add(key));
        },
    };
}

// What the server refused names its question (context.field): the same words at that field as the page's own, also for
// a rule the browser does not run. Null when the failure names no question of the form.
export function serverFieldErrors(blocks: FormBlock[] | undefined, answers: Answers, failure: unknown): Record<string, string> | null {
    // A card may wrap the failure in its own message: the question stays on the cause.
    type Refusal = {context?: {field?: unknown}; cause?: unknown} | null | undefined;
    let refusal = failure as Refusal;
    while (refusal && refusal.context?.field === undefined && refusal.cause) refusal = refusal.cause as Refusal;
    const key = refusal?.context?.field;
    const block = blocks?.filter(isFormField).find(field => field.key === key);
    if (!block) return null;
    const answer = answers[block.key];
    const empty = answer === undefined || answer === "" || (Array.isArray(answer) && !answer.length);
    return {[block.key]: empty ? t("forms.field.requiredEmpty") : checkText(block)};
}
