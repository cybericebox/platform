// The version of a setting on the server (the ETag of its read). A write sends it back in If-Match, so two organizers cannot
// silently overwrite each other: the second one gets 409 (ApiErrorCode.EventModified). One place keeps the versions, by
// what is written, so two sections of a page that write the same object share one.

// A scope names one versioned object of an event: "config", "event", "participant-form", "team-fields", "page:<id>", "form:<id>".
const key = (eventID: string, scope: string) => `${eventID}:${scope}`;
const versions = new Map<string, string>();
// Counts the writes of a scope: a read that started before a write ended may carry the version from before it.
const writes = new Map<string, number>();
const queues = new Map<string, Promise<unknown>>();

const etag = (response: Response) => response.headers?.get("ETag") ?? "";

export async function versionedRead(eventID: string, scope: string, read: () => Promise<Response>): Promise<Response> {
    const name = key(eventID, scope);
    const before = writes.get(name) ?? 0;
    const response = await read();
    if (response.ok && before === (writes.get(name) ?? 0)) rememberVersion(eventID, scope, etag(response));
    return response;
}

// Writes of one scope go one after another, each with the version the one before it got, so quick changes of one person
// never conflict. An answer without a version leaves none: the next write is unchecked until the object is read again.
export function versionedWrite(eventID: string, scope: string, write: (headers: Record<string, string>) => Promise<Response>): Promise<Response> {
    const name = key(eventID, scope);
    const next = (queues.get(name) ?? Promise.resolve()).then(async () => {
        const version = versions.get(name);
        const response = await write(version ? {"If-Match": version} : {});
        writes.set(name, (writes.get(name) ?? 0) + 1);
        if (response.ok) {
            const fresh = etag(response);
            if (fresh) versions.set(name, fresh); else versions.delete(name);
        }
        return response;
    });
    queues.set(name, next.catch(() => undefined));
    return next;
}

export function rememberVersion(eventID: string, scope: string, version: string): void {
    if (version) versions.set(key(eventID, scope), version);
}

// After a write that changes the object by another road, and whose answer says nothing about its version.
export function forgetVersion(eventID: string, scope: string): void {
    writes.set(key(eventID, scope), (writes.get(key(eventID, scope)) ?? 0) + 1);
    versions.delete(key(eventID, scope));
}

// For a read that carries no ETag (a list, or an answer with the object inside): the version is the moment of the last
// write, in microseconds, as the server renders it.
export function versionOfTime(time: string): string {
    const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d+))?(Z|[+-]\d\d:\d\d)$/.exec(time);
    if (!match) return "";
    const seconds = Date.parse(match[1] + match[3]);
    if (Number.isNaN(seconds)) return "";
    return `"${BigInt(seconds) * BigInt(1000) + BigInt((match[2] ?? "").padEnd(6, "0").slice(0, 6))}"`;
}

export function resetVersions(): void {
    versions.clear();
    writes.clear();
    queues.clear();
}
