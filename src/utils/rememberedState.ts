import {useState, type Dispatch, type SetStateAction} from "react";

// The tab and filters a page had, for this document only: coming back to the page shows them again. Nothing is stored
// in the browser, and a change of account or of access forgets it all (components/event/IdentityGuard).
const remembered = new Map<string, unknown>();

export function forgetRememberedState() {
    remembered.clear();
}

export function useRememberedState<T>(key: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
    const [value, setValue] = useState<T>(() => remembered.has(key) ? remembered.get(key) as T : initial instanceof Function ? initial() : initial);
    const set: Dispatch<SetStateAction<T>> = next => setValue(current => {
        const result = next instanceof Function ? next(current) : next;
        remembered.set(key, result);
        return result;
    });
    return [value, set];
}
