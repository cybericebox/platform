// The queries that follow the tasks: whoever changes visibility, hints or the sets invalidates them.
export const hiddenTasksKey = (eventID: string) => ["event-management-hidden-tasks", eventID];
export const hintsSwitchKey = (eventID: string) => ["event-management-hints", eventID];
