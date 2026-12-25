// The queries that follow the tasks: whoever changes visibility, hints or the sets invalidates them.
export const moduleShowingKey = (eventID: string) => ["event-management-module-showing", eventID];
export const hintsSwitchKey = (eventID: string) => ["event-management-hints", eventID];
