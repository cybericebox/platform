// Whether the site of the event is there for its visitors and participants: published and not withdrawn. The backend
// says the same in LifecycleStatus.OpenToParticipants; until then only the staff see the event.
const openStatuses = new Set([1, 2, 3]);

export const openToParticipants = (event: {Status?: number}): boolean => event.Status !== undefined && openStatuses.has(event.Status);
