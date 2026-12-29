import {useEffect, useState} from "react";

// The time now, moving each second while something on screen counts down.
export function useSecond(ticking: boolean): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!ticking) return;
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [ticking]);
    return now;
}
