// An entry code as it is typed: eight letters and digits in two groups, the dash put by itself.
const clean = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");

export function formatEntryCode(value: string): string {
    const code = clean(value).slice(0, 8);
    return code.length > 4 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

// Where the caret belongs after formatting: behind the same number of letters as before.
export function codeCaret(value: string, caret: number): number {
    const before = Math.min(clean(value.slice(0, caret)).length, 8);
    return before > 4 ? before + 1 : before;
}

export const isWholeEntryCode = (value: string) => clean(value).length === 8;
