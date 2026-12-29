// Who makes the browser ask before the page is left. Every guard says its owners by name: the page and the block, never
// a value. The browser's window itself says nothing, so in development the names of the last warnings are kept in
// localStorage, to be read after the fact.
export const leaveWarningsKey = "cib.leaveWarnings";
const kept = 20;

export type LeaveOwner = {page: string; block: string};
type Source = () => LeaveOwner[];

const sources = new Set<Source>();
const development = process.env.NODE_ENV !== "production";

// Every guard of the page, asked now: empty when a reload would lose nothing.
export function leaveOwners(): LeaveOwner[] {
    return [...sources].flatMap(source => source());
}

export function addLeaveSource(source: Source): () => void {
    sources.add(source);
    // The sweep over all pages reads this.
    if (development && typeof window !== "undefined") (window as Window & {__cibLeaveOwners?: Source}).__cibLeaveOwners = leaveOwners;
    return () => {sources.delete(source);};
}

export function noteLeaveWarning(owners: LeaveOwner[]) {
    if (!development || !owners.length) return;
    try {
        const before = JSON.parse(window.localStorage.getItem(leaveWarningsKey) ?? "[]");
        const next = [...(Array.isArray(before) ? before : []), {at: new Date().toISOString(), owners}].slice(-kept);
        window.localStorage.setItem(leaveWarningsKey, JSON.stringify(next));
    } catch { /* Storage is optional. */ }
}
