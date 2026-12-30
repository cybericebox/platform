"use client";

import {useState, type FocusEvent} from "react";
import type {FormBlock} from "@/api/manageParticipantForm";
import {formBlockErrors} from "./participantFormEditor";

// An error of a question is shown once the person has left its field or tried to save; a new question starts clean.
export function useQuestionErrors(scope: string) {
    const [tried, setTried] = useState<string | null>(null);
    const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
    const shown = (field: string) => tried === scope || touched.has(`${scope}:${field}`);
    return {
        tried: tried === scope,
        press: () => setTried(scope),
        shown,
        leave: (field: string) => (event: FocusEvent<HTMLElement>) => {
            if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
            const key = `${scope}:${field}`;
            setTouched(current => current.has(key) ? current : new Set(current).add(key));
        },
        errorsFor: (blocks: FormBlock[], index: number): Record<string, string | undefined> =>
            Object.fromEntries(Object.entries(formBlockErrors(blocks, index)).filter(([field]) => shown(`${blocks[index].id}:${field}`))),
    };
}
