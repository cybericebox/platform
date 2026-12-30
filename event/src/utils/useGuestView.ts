// The guest's view: who is inside (a participant, an organiser) reads a page as a guest does when its address carries
// ?view=guest. The constructor opens the main page so; any other address is the ordinary one.
import {useSyncExternalStore} from "react";

export const GUEST_VIEW_HREF = "/?view=guest";

const never = () => () => {};

export const useGuestView = (): boolean => useSyncExternalStore(never, () => new URLSearchParams(window.location.search).get("view") === "guest", () => false);
