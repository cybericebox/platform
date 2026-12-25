import {useRouter} from "next/navigation";

/**
 * The app router, or null where there is none: content is also rendered outside it (an isolated preview, a unit test).
 * useRouter only reads a context and throws when it is empty, so the hook order is the same either way.
 */
export function useOptionalRouter(): ReturnType<typeof useRouter> | null {
    try {
        return useRouter();
    } catch {
        return null;
    }
}
