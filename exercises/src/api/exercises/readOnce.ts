// One request for what several places ask in the same turn of the page (two copies of one menu mounting together);
// a later call reads again, so a read asked for after a change never gets an older answer.
export function readOnce<T>(read: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const asked = new Map<string, Promise<T>>()
  return (key) => {
    const shared = asked.get(key)
    if (shared) return shared
    const request = read(key)
    asked.set(key, request)
    queueMicrotask(() => { if (asked.get(key) === request) asked.delete(key) })
    return request
  }
}
