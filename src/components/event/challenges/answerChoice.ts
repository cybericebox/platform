import type {AnswerInput, AnswerOptions} from "@/api/participantChallenges";

export type ChoiceType = "one" | "many" | "match";
export const isChoice = (type: AnswerOptions["type"]): type is ChoiceType => type === "one" || type === "many" || type === "match";

// What the person has chosen: option ids, or for a matching table the right item of each left one.
export type Choice = {options: string[]; matches: Record<string, string>};
export const noChoice: Choice = {options: [], matches: {}};

// The answer to send; null while it is not complete (nothing chosen, or a left item without its pair).
export function choiceInput(answer: AnswerOptions, choice: Choice): AnswerInput | null {
    if (answer.type === "match") {
        const left = answer.left ?? [];
        if (!left.length || left.some(item => !choice.matches[item.id])) return null;
        return {Matches: left.map(item => ({Left: item.id, Right: choice.matches[item.id]}))};
    }
    return choice.options.length ? {Options: choice.options} : null;
}

// The team's last answer in words. A choice comes in its stored form, ids inside {options} or {matches}; anything else
// stays as it is.
export function lastAnswerText(answer: AnswerOptions, raw: string): string {
    if (!isChoice(answer.type)) return raw;
    let value: {options?: unknown; matches?: unknown} | null;
    try {value = JSON.parse(raw);} catch {return raw;}
    const textOf = (items: {id: string; text: string}[] | undefined, id: unknown) => items?.find(item => item.id === id)?.text;
    const parts = Array.isArray(value?.options) ? value.options.map(id => textOf(answer.options, id))
        : Array.isArray(value?.matches) ? (value.matches as {left?: unknown; right?: unknown}[]).map(match => {
            const left = textOf(answer.left, match?.left), right = textOf(answer.right, match?.right);
            return left && right ? `${left} — ${right}` : undefined;
        }) : [];
    return parts.length && parts.every(Boolean) ? parts.join("\n") : raw;
}

// One right item belongs to one left item: choosing a taken one moves it, and `from` names the row that lost it.
export function pairItem(matches: Record<string, string>, left: string, right: string): {matches: Record<string, string>; from: string | null} {
    const from = Object.keys(matches).find(other => other !== left && matches[other] === right) ?? null;
    const next = {...matches, [left]: right};
    if (from) delete next[from];
    return {matches: next, from};
}
