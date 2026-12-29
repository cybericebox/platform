// One request for what several places ask at the same moment. The callers that come in the same turn of the page
// (components mounting together) get the same answer; a later call reads again, so a read asked for after a change
// never gets the answer of an older one. `whileInFlight` also joins callers that come while the request is on its way:
// only for what the person's own actions do not change under it.
export function readOnce<T>(read: (key: string) => Promise<T>, whileInFlight = false): (key: string) => Promise<T> {
    const asked = new Map<string, Promise<T>>();
    return key => {
        const shared = asked.get(key);
        if (shared) return shared;
        const request = read(key);
        asked.set(key, request);
        const forget = () => { if (asked.get(key) === request) asked.delete(key); };
        if (whileInFlight) request.then(forget, forget);
        else queueMicrotask(forget);
        return request;
    };
}
