// A full navigation to another site (the sign-in on ID); replace() keeps the empty page out of the history.
export function leaveTo(url: string): void {
    window.location.replace(url);
}
