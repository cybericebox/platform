"use client";

import {createContext, useContext, useEffect} from "react";

export const CompactMenuContext = createContext<(compact: boolean) => void>(() => undefined);

// A page that needs the width (an editor with a canvas) folds the side menu while it is open. The person's own choice
// is neither read nor written: it returns with the next page.
export function useCompactMenu() {
    const set = useContext(CompactMenuContext);
    useEffect(() => {
        set(true);
        return () => set(false);
    }, [set]);
}
