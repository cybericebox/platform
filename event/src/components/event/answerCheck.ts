import type {FormField} from "@/api/manageParticipantForm";
import {t} from "@/i18n/t";

// The page's copy of the answer checks: the server decides, this only says the same at the field sooner.
export type AnswerCheck = NonNullable<FormField["check"]>;

export const maxPatternBytes = 300;
export const maxScale = 10;
// A pattern is run here only on a short answer.
const maxPatternAnswer = 256;

const blank = (value: unknown) => value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);

// The browser runs a pattern only when it reads it as the server (RE2) does and it cannot take long: no group
// extensions or RE2-only escapes, no repeated group, few unbounded repeats. Anything else is left to the server.
export function browserPattern(pattern: string): RegExp | null {
    if (pattern.length > maxPatternBytes || /\(\?|\[\[:|\\[AzQEpPCk1-9]|\)[*+{]/.test(pattern)) return null;
    if ((pattern.replace(/\\./g, "").match(/[*+]|\{\d*,\}/g)?.length ?? 0) > 2) return null;
    try {
        new RegExp(pattern, "u");
        return new RegExp(`^(?:${pattern})$`, "u");
    } catch {
        return null;
    }
}

function parseNumber(text: string): number {
    const normal = text.trim().replace(",", ".");
    return /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(normal) ? Number(normal) : Number.NaN;
}

const within = (n: number, min?: number, max?: number) => (min === undefined || n >= min) && (max === undefined || n <= max);

function passes(field: FormField, value: unknown): boolean {
    if (field.look === "scale") return typeof value === "number" && Number.isInteger(value) && within(value, 1, field.scaleMax);
    const check = field.check;
    if (!check) return true;
    if (check.type === "count") {
        if (!Array.isArray(value) || check.min === undefined) return true;
        return check.op === "at_least" ? value.length >= check.min : check.op === "at_most" ? value.length <= check.min : value.length === check.min;
    }
    if (check.type === "number" && check.op === "range") return typeof value === "number" && (!check.integer || Number.isInteger(value)) && within(value, check.min, check.max);
    if (typeof value !== "string") return true;
    const text = value.trim();
    if (check.type === "text") {
        if (check.op === "contains") return value.includes(check.value ?? "");
        if (check.op === "not_contains") return !value.includes(check.value ?? "");
        if (check.op === "email") return /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:.]+$/.test(text);
        if (check.op === "url") return /^https?:\/\/[^\s/?#]+\.[^\s]+$/i.test(text);
        const digits = text.replace(/\D/g, "").length;
        return /^\+?[0-9 ()\-.]+$/.test(text) && digits >= 7 && digits <= 15;
    }
    if (check.type === "number") {
        const n = parseNumber(value);
        if (!Number.isFinite(n)) return false;
        if (check.op === "integer") return Number.isInteger(n);
        if (check.op === "gt") return check.min === undefined || n > check.min;
        if (check.op === "lt") return check.max === undefined || n < check.max;
        return within(n, check.min, check.max);
    }
    if (check.type === "length") return check.op === "min" ? within([...value].length, check.min) : within([...value].length, undefined, check.max);
    const expression = value.length <= maxPatternAnswer ? browserPattern(check.value ?? "") : null;
    return !expression || expression.test(value) === (check.op === "matches");
}

// The text shown when an answer does not pass: the organiser's own, else the usual one of the rule.
export function checkText(field: FormField): string {
    if (field.look === "scale") return t("forms.check.scale", {max: field.scaleMax ?? 0});
    const check = field.check;
    if (!check) return t("forms.check.other");
    if (check.message?.trim()) return check.message;
    const vars = {min: check.min ?? "", max: check.max ?? "", value: check.value ?? ""};
    if (check.type === "count") return t(check.op === "at_least" ? "forms.check.atLeast" : check.op === "at_most" ? "forms.check.atMost" : "forms.check.exactly", {count: check.min ?? 0});
    if (check.type === "text") {
        if (check.op === "email") return t("forms.check.email");
        if (check.op === "url") return t("forms.check.url");
        if (check.op === "phone") return t("forms.check.phone");
        return t(check.op === "contains" ? "forms.check.contains" : "forms.check.notContains", vars);
    }
    if (check.type === "length") return t(check.op === "min" ? "forms.check.minLength" : "forms.check.maxLength", vars);
    if (check.type === "pattern") return t("forms.check.pattern");
    if (check.op === "integer") return t("forms.check.integer");
    if (check.op === "gt") return t("forms.check.gt", vars);
    if (check.op === "lt") return t("forms.check.lt", vars);
    if (check.min !== undefined && check.max !== undefined) return t(check.integer ? "forms.check.betweenWhole" : "forms.check.between", vars);
    if (check.min !== undefined) return t(check.integer ? "forms.check.fromWhole" : "forms.check.from", vars);
    if (check.max !== undefined) return t(check.integer ? "forms.check.toWhole" : "forms.check.to", vars);
    return t("forms.check.integer");
}

// What is wrong with an answer, if anything. An answer equal to the stored one is not looked at again, and an empty
// one is the business of «required».
export function answerError(field: FormField, value: unknown, stored?: unknown): string | undefined {
    if (blank(value) || (stored !== undefined && JSON.stringify(stored) === JSON.stringify(value)) || passes(field, value)) return undefined;
    return checkText(field);
}
