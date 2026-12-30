import type {JournalFilters} from "@/api/manageJournal";

export type JournalPageParams = {objectType?: string; objectId?: string; actorId?: string; action?: string};

// The address may open the log already narrowed: ?objectType=participant|team|..., &objectId=<id>, &actorId=<id>,
// &action=<group such as team or an action such as team.hidden_changed>.
export const journalInitialFilters = (params: JournalPageParams): Partial<JournalFilters> => ({
    objectType: params.objectType || null, objectID: params.objectId || null, actorIDs: params.actorId ? [params.actorId] : [], groups: params.action ? [params.action] : [],
});
