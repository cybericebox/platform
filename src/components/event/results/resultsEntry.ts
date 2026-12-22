import {resultsAvailability, type ResultsAvailability} from "@/types/resultsAvailability";

// Where the viewer's results live. ResultsPage and ResultsPageOwn come with the event info (of the public read, or of
// the participant's): every event has a built-in page at /scoreboard unless the organizers published their own page
// with the results block.
export type ResultsSource = {CanViewResults: boolean; ResultsAvailability?: ResultsAvailability; ResultsPage?: string; ResultsPageOwn?: boolean};

export const builtinResultsHref = "/scoreboard";

// Before the start there is nothing to show; after it «Who sees the results» decides. The staff read them always.
export function mayViewResults(availability: ResultsAvailability, {staff, started}: {staff: boolean; started: boolean}): boolean {
    // "not_started" of a started event is an answer read before the start.
    return started && (staff || availability === "available" || availability === "not_started");
}

// The menu item: nothing for one who may not see the results. With an own page it leads there (when this viewer may
// open it), never to the built-in one.
export function resultsHref(source: ResultsSource, viewer: {staff: boolean; started: boolean; availability?: ResultsAvailability}): string | null {
    // An API without the field has no built-in page to lead to.
    if (source.ResultsPageOwn === undefined) return null;
    if (!mayViewResults(viewer.availability ?? resultsAvailability(source), viewer)) return null;
    if (!source.ResultsPageOwn) return builtinResultsHref;
    return source.ResultsPage ? `/${source.ResultsPage}` : null;
}
