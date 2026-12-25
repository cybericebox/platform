import type {CorrectionChoice, QuestionChoiceVariant} from "@/api/manageCorrections";

// A set of options or pairs in words; null when an item is not among the variant's.
export function choiceWords(variant: QuestionChoiceVariant | undefined, choice: CorrectionChoice): string | null {
    if (!variant) return null;
    const textOf = (items: {ID: string; Text: string}[], id: string) => items.find(item => item.ID === id)?.Text;
    const pairs = (choice.Matches ?? []).map(match => {
        const left = textOf(variant.Left, match.Left), right = textOf(variant.Right, match.Right);
        return left && right ? `${left} — ${right}` : undefined;
    });
    const parts = [...(choice.Options ?? []).map(id => textOf(variant.Options, id)), ...pairs];
    return parts.length && parts.every(Boolean) ? parts.join("; ") : null;
}
