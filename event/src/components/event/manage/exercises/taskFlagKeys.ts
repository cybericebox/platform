// The queries that follow the tasks: whoever changes visibility, hints or the sets invalidates them.
export const moduleShowingKey = (eventID: string) => ["event-management-module-showing", eventID];
// How often «what participants see now» is asked: at once after the moment the next module shows, often while nobody
// sees any module (the bar over every page), rarely otherwise and once the event is over. Whoever changes the tasks, and
// the stream of the run, invalidate it. With `streamed` the stream tells every change, so only the moment the next
// module shows is waited for.
export function showingEvery(showing: {Started: boolean; Finished: boolean; Visible: number; NextShowAt?: string | null} | undefined, now = Date.now(), streamed = false): number | false {
    const next = showing?.NextShowAt ? Date.parse(showing.NextShowAt) - now : NaN;
    if (streamed) return next > 0 && !showing?.Finished ? next + 1000 : false;
    if (showing?.Finished) return 300_000;
    const every = showing && showing.Started && showing.Visible === 0 ? 30_000 : 60_000;
    return next > 0 ? Math.min(every, next + 1000) : every;
}
export const hintsSwitchKey = (eventID: string) => ["event-management-hints", eventID];
