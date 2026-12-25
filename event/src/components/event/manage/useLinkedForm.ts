"use client";

import {useEffect, useRef} from "react";

// A link names the item to open (?form=<id>): it is chosen once, when the list is in and has it. A later choice of another one stays
// the user's, even when the list is read again.
export function useLinkedItem(param: string | null | undefined, items: ReadonlyArray<{ID: string}> | undefined, select: (id: string) => void) {
    const applied = useRef<string | null>(null);
    useEffect(() => {
        if (!param || applied.current === param || !items?.some(item => item.ID === param)) return;
        applied.current = param;
        select(param);
    }, [param, items, select]);
}
